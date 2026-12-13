import { asc, desc, eq, like } from 'drizzle-orm';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callTool, connectionScope } from '../../../../tests/helpers/mcp';
import { createUser } from '../../../../tests/helpers/users';
import { getLocale, overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { createApiToken } from '#lib/server/connections.ts';
import { db } from '#lib/server/db/index.ts';
import { folder, folderChange, note, teamEvent, user } from '#lib/server/db/schema.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import {
	acceptInvitation,
	createTeam,
	exportTeamEvents,
	inviteMember,
	recentTeamEvents,
	teamFor
} from '#lib/server/teams/teams.ts';
import { load } from './+page.server';
import Page from './+page.svelte';
import type { PageData } from './$types';

// The page renders outside the app: its address is fixed and its forms post nowhere.
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/settings/team'), form: null, status: 200 },
	navigating: { to: null }
}));

const locale = getLocale;
afterEach(() => overwriteGetLocale(locale));

let admin: string;
let member: string;
let teamId: string;
let mount: string;
let site: Scope;
let claude: Scope;

beforeEach(async () => {
	admin = await createUser('Admin');
	member = await createUser('Rui');
	await createTeam({
		creatorId: admin,
		name: `Equipa ${Math.random().toString(36).slice(2, 8)}`,
		trial: true
	});
	const [{ email }] = await db.select({ email: user.email }).from(user).where(eq(user.id, member));
	const { invitation } = await inviteMember(admin, email);
	await acceptInvitation(member, invitation.id);
	const team = (await teamFor(admin))!;
	teamId = team.id;
	mount = `@${team.mount}`;
	site = siteScope(member);
	const { connection } = await createApiToken({
		userId: member,
		name: 'Claude do Rui',
		access: 'write',
		folderIds: 'all'
	});
	claude = connectionScope(member, connection.id);
});

/** The folder events of the log, oldest first. */
async function folderEvents() {
	const rows = await db
		.select()
		.from(teamEvent)
		.where(eq(teamEvent.teamId, teamId))
		.orderBy(asc(teamEvent.at));
	return rows
		.filter((e) => e.kind.startsWith('folder_'))
		.map((e) => ({
			kind: e.kind,
			actor: e.actorId,
			via: e.via,
			subject: e.subject,
			details: e.details
		}));
}

/** What a member does to the folders of the space: on the site, then through the connector. */
async function changeFolders() {
	await ws.createFolder(site, `${mount}/Obra/Vazia`);
	await ws.renameFolder(site, `${mount}/Obra`, `${mount}/Casa`);
	await ws.renameFolder(site, `${mount}/Casa`, `${mount}/Arquivo/Casa`);
	await ws.deleteFolder(site, `${mount}/Arquivo`);
	await ws.createFolder(siteScope(admin), `${mount}/Vazia/Skills`);
	await ws.createFolder(site, `${mount}/Rascunhos`);
	const deleted = await callTool(claude, 'delete_folder', { path: `${mount}/Rascunhos` });
	expect(deleted.isError).toBe(false);
}

describe('the changes to folders in the audit log of a team', () => {
	it('has one event for each create, rename, move and delete, with who made it', async () => {
		await changeFolders();
		const bySite = { actor: member, via: null };
		expect(await folderEvents()).toEqual([
			{ kind: 'folder_created', ...bySite, subject: 'Obra/Vazia', details: {} },
			{ kind: 'folder_renamed', ...bySite, subject: 'Casa', details: { from: 'Obra' } },
			{ kind: 'folder_moved', ...bySite, subject: 'Arquivo/Casa', details: { from: 'Casa' } },
			{ kind: 'folder_deleted', ...bySite, subject: 'Arquivo', details: {} },
			{ kind: 'folder_created', actor: admin, via: null, subject: 'Vazia/Skills', details: {} },
			{ kind: 'folder_created', ...bySite, subject: 'Rascunhos', details: {} },
			{
				kind: 'folder_deleted',
				actor: member,
				via: 'Claude do Rui',
				subject: 'Rascunhos',
				details: {}
			}
		]);
		expect(await db.select().from(folderChange).where(eq(folderChange.actorId, member))).toEqual(
			[]
		);
		const { csv } = await exportTeamEvents(admin);
		expect(csv).toMatch(/,folder_renamed,Rui <[^,]+>,site,Casa,"\{""from"":""Obra""\}"\r\n/);
		expect(csv).toMatch(/,folder_deleted,Rui <[^,]+>,Claude do Rui,Rascunhos,\r\n/);
	});

	it('has the folder first on the page and last in the CSV when many notes go with it', async () => {
		await ws.createFolder(site, `${mount}/Obra`);
		const [{ ownerId, path }] = await db
			.select({ ownerId: folder.ownerId, path: folder.path })
			.from(folder)
			.where(like(folder.path, '%/Obra'))
			.orderBy(desc(folder.createdAt))
			.limit(1);
		// More notes than the page has lines.
		const names = Array.from({ length: 60 }, (_, i) => `Nota ${String(i).padStart(2, '0')}.md`);
		await db
			.insert(note)
			.values(names.map((n) => ({ ownerId, path: `${path}/${n}`, content: 'x' })));
		const deleted = await callTool(claude, 'delete_folder', {
			path: `${mount}/Obra`,
			recursive: true
		});
		expect(deleted.isError).toBe(false);

		const page = await recentTeamEvents(admin);
		expect(page.map((e) => `${e.kind} ${e.subject}`)).toEqual([
			'folder_deleted Obra',
			...names
				.slice(-49)
				.reverse()
				.map((n) => `note_deleted Obra/${n}`)
		]);
		const { csv } = await exportTeamEvents(admin);
		const events = csv
			.trimEnd()
			.split('\r\n')
			.map((l) => l.split(','));
		expect(events.slice(-61).map((e) => `${e[1]} ${e[4]}`)).toEqual([
			...names.map((n) => `note_deleted Obra/${n}`),
			'folder_deleted Obra'
		]);
	});

	it('has none for a folder that a note makes, nor for an operation that fails', async () => {
		await ws.writeNote(site, `${mount}/Obra/Sub/Nota.md`, 'x');
		await expect(ws.createFolder(site, `${mount}/Obra`)).rejects.toMatchObject({ code: 'exists' });
		await expect(ws.renameFolder(site, `${mount}/Obra`, `${mount}/Skills`)).rejects.toMatchObject({
			code: 'read_only'
		});
		const refused = await callTool(claude, 'delete_folder', { path: `${mount}/Obra` });
		expect(refused.isError).toBe(true);
		expect(await folderEvents()).toEqual([]);
	});

	it('is on the page of the admins in words, in each language', async () => {
		await changeFolders();
		const data = (await load({
			locals: { user: { id: admin, name: 'Admin' } },
			url: new URL('http://localhost/settings/team')
		} as never)) as PageData;
		const show = (language: 'en' | 'pt-pt') => {
			overwriteGetLocale(() => language);
			const { body } = render(Page, { props: { data, form: null, params: {} } });
			const log = body.slice(body.indexOf('data-testid="team-audit"'));
			return log
				.slice(log.indexOf('>') + 1)
				.replace(/<!--.*?-->/gs, '')
				.replace(/<[^>]*>/g, ' ')
				.replace(/\s+/g, ' ');
		};
		const en = show('en');
		for (const words of [
			'Created folder Obra/Vazia',
			'Renamed folder Obra → to Casa',
			'Moved folder Casa → to Arquivo/Casa',
			'Deleted folder Arquivo'
		]) {
			expect(en).toContain(words);
		}
		expect(en).toMatch(/Deleted folder Rascunhos [^·]+· Rui &lt;[^·]+· via Claude do Rui/);
		const pt = show('pt-pt');
		for (const words of [
			'Criou a pasta Obra/Vazia',
			'Mudou o nome da pasta Obra → para Casa',
			'Moveu a pasta Casa → para Arquivo/Casa',
			'Apagou a pasta Rascunhos'
		]) {
			expect(pt).toContain(words);
		}
	});
});
