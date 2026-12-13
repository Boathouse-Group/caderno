import { stringify } from 'devalue';
import { and, eq } from 'drizzle-orm';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callTool, connectionScope } from '../../../../tests/helpers/mcp';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { getLocale, overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { createApiToken } from '#lib/server/connections.ts';
import { db } from '#lib/server/db/index.ts';
import { folder, folderChange, user } from '#lib/server/db/schema.ts';
import * as folderChanges from '#lib/server/notes/folder-changes.ts';
import { ACTIVITY_DAYS, listTrash, restoreFromTrash } from '#lib/server/notes/history.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import { folderIdsByPath, setFolderFlags } from '#lib/server/notes/service.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { load } from './+page.server';
import Page from './+page.svelte';
import type { PageData } from './$types';

const locale = getLocale;
afterEach(() => {
	overwriteGetLocale(locale);
	vi.restoreAllMocks();
});

let ana: string;
let site: Scope;
beforeEach(async () => {
	ana = await createUser('Ana');
	site = siteScope(ana);
});

const loadPage = async (userId: string) =>
	(await load({ locals: { user: { id: userId } } } as never)) as PageData;

/** A change as `kind path`, or `kind old > new`. */
const line = (c: { kind: string; path: string; previousPath?: string | null }) =>
	`${c.kind} ${c.previousPath ? `${c.previousPath} > ` : ''}${c.path}`;

/** The card's folder changes: who made each one, then the change. */
const others = (data: PageData) =>
	data.folderChanges.map((c) => `${c.byYou ? 'you' : 'other'}: ${line(c)}`);

async function connect(userId: string, name: string): Promise<Scope> {
	const { connection } = await createApiToken({ userId, name, access: 'write', folderIds: 'all' });
	return connectionScope(userId, connection.id);
}

const recorded = (ownerId: string) =>
	db.select().from(folderChange).where(eq(folderChange.ownerId, ownerId));

/** Shares a folder of Ana's with a new person, who may write in it. */
async function shareWithRui(path: string): Promise<string> {
	const rui = await createUser('Rui');
	const [{ email }] = await db.select({ email: user.email }).from(user).where(eq(user.id, rui));
	const [folderId] = await folderIdsByPath(ana, [path]);
	await shareAccepted({ ownerId: ana, folderId, email, access: 'write' });
	return rui;
}

describe('the changes to folders in the activity', () => {
	it('has one for each create, rename, move and delete, with who made it', async () => {
		const claude = await connect(ana, 'Claude');
		await ws.createFolder(site, 'Obra/Vazia');
		await ws.renameFolder(site, 'Obra', 'Casa');
		await ws.renameFolder(site, 'Casa', 'Arquivo/Casa');
		const deleted = await callTool(claude, 'delete_folder', { path: 'Arquivo/Casa/Vazia' });
		expect(deleted.isError).toBe(false);
		await ws.deleteFolder(site, 'Arquivo');

		const data = await loadPage(ana);
		expect(others(data)).toEqual([
			'you: deleted Arquivo',
			'you: moved Casa > Arquivo/Casa',
			'you: renamed Obra > Casa',
			'you: created Obra/Vazia'
		]);
		expect(data.activity.map((c) => [c.name, c.recent.map(line)])).toEqual([
			['Claude', ['deleted Arquivo/Casa/Vazia']]
		]);
	});

	it('has none for a folder that a note makes, nor for an operation that fails', async () => {
		await ws.writeNote(site, 'Obra/Sub/Nota.md', 'x');
		await ws.moveNote(site, 'Obra/Sub/Nota.md', 'Outra/Nota.md');
		await ws.deleteNote(site, 'Outra/Nota.md');
		const [binned] = await listTrash(ana);
		await restoreFromTrash(ana, binned.id);
		await setFolderFlags(ana, 'Obra', { isPrivate: true });

		const claude = await connect(ana, 'Claude');
		await expect(ws.createFolder(site, 'Outra')).rejects.toMatchObject({ code: 'exists' });
		await expect(ws.renameFolder(site, 'Outra', 'Obra')).rejects.toMatchObject({ code: 'exists' });
		await expect(ws.deleteFolder(site, 'Obra')).rejects.toMatchObject({ reason: 'marked' });
		const refused = await callTool(claude, 'delete_folder', { path: 'Outra' });
		expect(refused.isError).toBe(true);
		expect(await recorded(ana)).toEqual([]);
	});

	it.each([
		{ name: 'create', run: () => ws.createFolder(site, 'Nova/Sub') },
		{ name: 'rename', run: () => ws.renameFolder(site, 'Obra', 'Casa') },
		{ name: 'delete', run: () => ws.deleteFolder(site, 'Obra') }
	])('is written in the transaction of the operation ($name)', async ({ run }) => {
		await ws.writeNote(site, 'Obra/Nota.md', 'x');
		const record = folderChanges.recordFolderChange;
		vi.spyOn(folderChanges, 'recordFolderChange').mockImplementation(async (...args) => {
			await record(...args);
			throw new Error('the operation fails after it');
		});
		await expect(run()).rejects.toThrow('the operation fails after it');
		expect(await recorded(ana)).toEqual([]);
		const paths = await db
			.select({ path: folder.path })
			.from(folder)
			.where(eq(folder.ownerId, ana));
		expect(paths).toEqual([{ path: 'Obra' }]);
		expect((await ws.readNote(site, 'Obra/Nota.md')).content).toBe('x');
	});

	it("shows a share recipient's change to the owner only, with no connection name", async () => {
		await ws.createFolder(site, 'Obra/Sala');
		await ws.createFolder(site, 'Obra/Cozinha');
		const rui = await shareWithRui('Obra');
		const phone = await connect(rui, 'Telefone do Rui');
		await ws.renameFolder(siteScope(rui), '@Obra/Sala', '@Obra/Quarto');
		await callTool(phone, 'delete_folder', { path: '@Obra/Cozinha' });

		const seen = ['other: deleted Obra/Cozinha', 'other: renamed Obra/Sala > Obra/Quarto'];
		const mine = await loadPage(ana);
		expect(others(mine).slice(0, 2)).toEqual(seen);
		expect(stringify(mine)).not.toMatch(/Telefone|Rui/);
		const theirs = await loadPage(rui);
		expect(theirs.folderChanges).toEqual([]);
		expect(theirs.activity.map((c) => c.recent)).toEqual([[]]);

		// The account is gone, and the change is still someone else's.
		await db.delete(user).where(eq(user.id, rui));
		expect(others(await loadPage(ana)).slice(0, 2)).toEqual(seen);
	});

	it('shows the 10 newest of a card, notes and folders together by date', async () => {
		const claude = await connect(ana, 'Claude');
		await ws.writeNote(claude, 'Obra/A.md', 'x');
		for (let i = 1; i <= 4; i++) {
			await ws.createFolder(claude, `P${i}`);
			await ws.writeNote(claude, `N${i}.md`, 'x');
		}
		await ws.renameFolder(claude, 'Obra', 'Casa');
		for (let i = 1; i <= 12; i++) await ws.createFolder(site, `S${i}`);

		const data = await loadPage(ana);
		expect(data.activity[0].recent.map((c) => `${c.on} ${line(c)}`)).toEqual([
			// The folder first: the note moved with it, at the same moment.
			'folder renamed Obra > Casa',
			'note move Casa/A.md',
			'note create N4.md',
			'folder created P4',
			'note create N3.md',
			'folder created P3',
			'note create N2.md',
			'folder created P2',
			'note create N1.md',
			'folder created P1'
		]);
		expect(others(data)).toEqual(Array.from({ length: 10 }, (_, i) => `you: created S${12 - i}`));
	});

	it('leaves out what is older than the period', async () => {
		const claude = await connect(ana, 'Claude');
		for (const scope of [site, claude]) {
			for (const age of [ACTIVITY_DAYS + 1, ACTIVITY_DAYS - 1]) {
				const path = `${scope.agent ? 'agent' : 'site'}-${age}`;
				await ws.createFolder(scope, path);
				await db
					.update(folderChange)
					.set({ createdAt: new Date(Date.now() - age * 24 * 3600 * 1000) })
					.where(and(eq(folderChange.ownerId, ana), eq(folderChange.path, path)));
			}
		}
		const data = await loadPage(ana);
		expect(others(data)).toEqual([`you: created site-${ACTIVITY_DAYS - 1}`]);
		expect(data.activity[0].recent.map(line)).toEqual([`created agent-${ACTIVITY_DAYS - 1}`]);
	});
});

describe('the activity page', () => {
	/** The text of each card that has the mark, with one space between its parts. */
	function cards(body: string, testid: string): string[] {
		return body
			.split(/(?=data-testid=")/)
			.filter((part) => part.startsWith(`data-testid="${testid}"`))
			.map((part) =>
				part
					.slice(part.indexOf('>') + 1)
					.replace(/<!--.*?-->/gs, '')
					.replace(/<[^>]*>/g, ' ')
					.replace(/\s+/g, ' ')
					.trim()
			);
	}

	function show(data: PageData, language: 'en' | 'pt-pt'): string {
		overwriteGetLocale(() => language);
		return render(Page, { props: { data, form: null, params: {} } }).body;
	}

	it('says each change in words, in each language', async () => {
		await ws.createFolder(site, 'Obra/Vazia');
		await ws.renameFolder(site, 'Obra', 'Casa');
		const rui = await shareWithRui('Casa');
		await ws.renameFolder(siteScope(rui), '@Casa/Vazia', '@Casa/Nova');
		const claude = await connect(ana, 'Claude');
		await ws.createFolder(claude, 'Arquivo');
		await ws.renameFolder(claude, 'Arquivo', 'Outra/Arquivo');
		await callTool(claude, 'delete_folder', { path: 'Outra/Arquivo' });
		const data = await loadPage(ana);

		const en = show(data, 'en');
		const [other] = cards(en, 'activity-folder-changes');
		expect(other).toMatch(/^Other changes to folders /);
		expect(other).toContain(
			'Folder renamed Casa/Vazia → to Casa/Nova A person you share this folder with'
		);
		expect(other).toContain('Folder renamed Obra → to Casa You, on the site');
		expect(other).toContain('Folder created Obra/Vazia You, on the site');
		const [card] = cards(en, 'activity-card');
		expect(card).toContain('Folder deleted Outra/Arquivo');
		expect(card).toContain('Folder moved Arquivo → to Outra/Arquivo');
		expect(card).toContain('Folder created Arquivo');
		// A screen reader hears the word, and not the arrow.
		expect(en).toMatch(/<span aria-hidden="true">→<\/span>\s*<span class="sr-only">to<\/span>/);

		const pt = show(data, 'pt-pt');
		const [outras] = cards(pt, 'activity-folder-changes');
		expect(outras).toMatch(/^Outras mudanças nas pastas /);
		expect(outras).toContain(
			'Pasta com novo nome Casa/Vazia → para Casa/Nova Uma pessoa com quem partilhas esta pasta'
		);
		expect(outras).toContain('Pasta criada Obra/Vazia Tu, no site');
		const [cartao] = cards(pt, 'activity-card');
		expect(cartao).toContain('Pasta apagada Outra/Arquivo');
		expect(cartao).toContain('Pasta movida Arquivo → para Outra/Arquivo');
	});

	it('shows the card with no connection, and the empty state only with nothing at all', async () => {
		const empty = show(await loadPage(ana), 'en');
		expect(empty).toContain('No activity yet');
		expect(cards(empty, 'activity-folder-changes')).toEqual([]);

		await connect(ana, 'Claude');
		const quiet = show(await loadPage(ana), 'en');
		expect(cards(quiet, 'activity-card')[0]).toContain(
			'No changes to notes or folders in this period.'
		);
		expect(cards(quiet, 'activity-folder-changes')).toEqual([]);

		const rui = await createUser('Rui');
		await ws.createFolder(siteScope(rui), 'Obra');
		const alone = show(await loadPage(rui), 'en');
		expect(alone).not.toContain('No activity yet');
		expect(cards(alone, 'activity-card')).toEqual([]);
		expect(cards(alone, 'activity-folder-changes')).toHaveLength(1);
	});
});
