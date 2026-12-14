import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { noteVersion, team, user } from '#lib/server/db/schema.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import { LimitError } from '#lib/server/plans/plans.ts';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { acceptInvitation, createTeam, inviteMember, teamFor } from '#lib/server/teams/teams.ts';
import { closeEndedTrials } from '#lib/server/teams/trial.ts';
import { listTrash, restoreFromTrash } from './history';
import { NoteError, siteScope, type NoteErrorReason } from './scope';
import * as service from './service';
import { actionError, childPath, creatableFolders } from './site';
import * as ws from './workspace';

/*
 * Creating, renaming, moving and deleting notes and folders from the site. Every path goes
 * through the workspace and the notes service, so the rules are the connector's rules.
 */

const config: PlansConfig = {
	defaultPlan: 'free',
	plans: {
		free: {
			notes: 120,
			notesPerAcceptedInvite: 0,
			notesMax: null,
			assistants: 3,
			historyDays: null,
			sharedFolders: null,
			warnAtNotes: [],
			checkout: false
		},
		personal: {
			notes: null,
			notesPerAcceptedInvite: 0,
			notesMax: null,
			assistants: null,
			historyDays: null,
			sharedFolders: null,
			warnAtNotes: [],
			checkout: true
		}
	},
	teams: {
		memberPlan: 'personal',
		minSeats: 3,
		maxSeats: 8,
		trial: { days: 21, seats: 4 },
		checkout: true
	}
};

beforeEach(() => setPlansConfigForTests(config));
afterEach(() => setPlansConfigForTests(undefined));

async function refused(
	run: Promise<unknown>
): Promise<{ code: NoteError['code']; reason?: NoteErrorReason }> {
	try {
		await run;
	} catch (err) {
		if (err instanceof NoteError) return { code: err.code, reason: err.reason };
		throw err;
	}
	throw new Error('expected a refusal');
}

async function emailOf(id: string): Promise<string> {
	return (await db.select({ e: user.email }).from(user).where(eq(user.id, id)))[0].e;
}

async function folderId(userId: string, path: string): Promise<string> {
	return (await service.folderIdsByPath(userId, [path]))[0];
}

const paths = async (userId: string) => (await ws.listNotes(siteScope(userId))).map((n) => n.path);

describe('own notebook on the site', () => {
	let me: string;
	beforeEach(async () => {
		me = await createUser('Ana');
	});

	it('creates a note only where none exists, and an empty folder', async () => {
		const site = siteScope(me);
		const created = await ws.writeNote(site, childPath('Ideias', 'Primeira'), '', {
			expectedVersion: 0
		});
		expect(created).toMatchObject({ path: 'Ideias/Primeira.md', created: true });
		expect(
			actionError(
				await ws
					.writeNote(site, 'Ideias/Primeira', '', { expectedVersion: 0 })
					.catch((e: unknown) => e),
				false
			)
		).toEqual({ code: 'exists' });

		expect(await ws.createFolder(site, 'Ideias/Vazia')).toEqual({ path: 'Ideias/Vazia' });
		expect((await ws.listFolders(site)).map((f) => f.path)).toContain('Ideias/Vazia');
		expect(await refused(ws.createFolder(site, 'Ideias/Vazia'))).toMatchObject({ code: 'exists' });
	});

	it('normalises names and refuses the ones that would break paths or links', async () => {
		const site = siteScope(me);
		expect(() => childPath('A', 'b/c')).toThrow(NoteError);
		expect(() => childPath('A', 'b\\c')).toThrow(NoteError);
		expect(await refused(ws.createFolder(site, ' x ] y '))).toMatchObject({ code: 'invalid_path' });
		expect(await refused(ws.writeNote(site, 'a|b', '', { expectedVersion: 0 }))).toMatchObject({
			code: 'invalid_path'
		});
		// A leading @ names a shared folder, never an own one.
		expect(await refused(ws.createFolder(site, '@Nova'))).toMatchObject({ code: 'not_found' });
		expect((await ws.createFolder(site, ' Projetos \\ Casa ')).path).toBe('Projetos/Casa');
	});

	it('renames a note with its links updated, as the connector does, recorded as made on the site', async () => {
		const site = siteScope(me);
		await ws.writeNote(site, 'Plano.md', 'o plano');
		await ws.writeNote(site, 'Diário.md', 'ver [[Plano]] e [[Plano#Topo|o plano]]');
		const moved = await ws.moveNote(site, 'Plano.md', childPath('Trabalho', 'Plano 2026'));
		expect(moved).toMatchObject({ to: 'Trabalho/Plano 2026.md', updatedLinks: ['Diário.md'] });
		expect((await ws.readNote(site, 'Diário.md')).content).toBe(
			// A top-level note's name is also its path, so the links take the full new path.
			'ver [[Trabalho/Plano 2026]] e [[Trabalho/Plano 2026#Topo|o plano]]'
		);
		const [v] = await db
			.select()
			.from(noteVersion)
			.where(and(eq(noteVersion.path, 'Trabalho/Plano 2026.md'), eq(noteVersion.kind, 'move')));
		expect(v).toMatchObject({ actorUserId: me, connectionId: null });
	});

	it('renames a folder with its notes, links, marks, ids and the notes in its recycle bin', async () => {
		const site = siteScope(me);
		await ws.writeNote(site, 'Casa/Obras.md', 'ver [[Casa/Compras]]');
		await ws.writeNote(site, 'Casa/Sala/Cor.md', 'azul');
		await ws.writeNote(site, 'Casa/Compras.md', 'tinta');
		await ws.writeNote(site, 'Casa/Velha.md', 'antiga');
		await ws.writeNote(site, 'Índice.md', '[[Casa/Obras]], [[Cor]] e [[Casa/Sala/Cor.md]]');
		await ws.deleteNote(site, 'Casa/Velha.md');
		await service.setFolderFlags(me, 'Casa/Sala', { isPrivate: true });
		const salaId = await folderId(me, 'Casa/Sala');

		const r = await ws.renameFolder(site, 'Casa', childPath('', 'Lar'));
		expect(r).toMatchObject({ from: 'Casa', to: 'Lar', moved: 3 });
		expect(r.updatedLinks).toEqual(['Lar/Obras.md', 'Índice.md']);
		expect((await paths(me)).sort()).toEqual([
			'Lar/Compras.md',
			'Lar/Obras.md',
			'Lar/Sala/Cor.md',
			'Índice.md'
		]);
		expect((await ws.readNote(site, 'Índice.md')).content).toBe(
			'[[Lar/Obras]], [[Cor]] e [[Lar/Sala/Cor.md]]'
		);
		expect((await ws.readNote(site, 'Lar/Obras.md')).content).toBe('ver [[Lar/Compras]]');
		// The folder row moved: same id, still private, nothing left at the old path.
		expect(await folderId(me, 'Lar/Sala')).toBe(salaId);
		const folders = await ws.listFolders(site);
		expect(folders.find((f) => f.path === 'Lar/Sala')?.ownPrivate).toBe(true);
		expect(folders.some((f) => f.path.startsWith('Casa'))).toBe(false);
		// A note deleted before the rename comes back inside the renamed folder.
		const [old] = await listTrash(me);
		expect(old.path).toBe('Lar/Velha.md');
		expect(await restoreFromTrash(me, old.id)).toEqual({ path: 'Lar/Velha.md' });

		expect(await refused(ws.renameFolder(site, 'Lar', 'Lar/Dentro'))).toMatchObject({
			code: 'invalid_request'
		});
		await ws.createFolder(site, 'Outra');
		expect(await refused(ws.renameFolder(site, 'Lar', 'Outra'))).toMatchObject({ code: 'exists' });
		expect(await refused(ws.renameFolder(site, 'Nenhuma', 'Nova'))).toMatchObject({
			code: 'not_found'
		});
	});

	it('renames a folder with emoji in its path, and its deleted notes get the correct paths', async () => {
		const site = siteScope(me);
		for (const path of ['viva', 'x', 'Sub 🥕/viva', 'Sub 🥕/y']) {
			await ws.writeNote(site, `Casa 🏡/🍳🍳 A/${path}.md`, path);
		}
		await ws.deleteNote(site, 'Casa 🏡/🍳🍳 A/x.md');
		await ws.deleteNote(site, 'Casa 🏡/🍳🍳 A/Sub 🥕/y.md');

		await ws.renameFolder(site, 'Casa 🏡/🍳🍳 A', 'Casa 🏡/B 🫕');
		const live = ['Casa 🏡/B 🫕/Sub 🥕/viva.md', 'Casa 🏡/B 🫕/viva.md'];
		expect((await paths(me)).sort()).toEqual(live);
		const trash = await listTrash(me);
		expect(trash.map((t) => t.path).sort()).toEqual([
			'Casa 🏡/B 🫕/Sub 🥕/y.md',
			'Casa 🏡/B 🫕/x.md'
		]);
		for (const t of trash) expect(await restoreFromTrash(me, t.id)).toEqual({ path: t.path });
		expect((await paths(me)).sort()).toEqual([
			'Casa 🏡/B 🫕/Sub 🥕/viva.md',
			'Casa 🏡/B 🫕/Sub 🥕/y.md',
			'Casa 🏡/B 🫕/viva.md',
			'Casa 🏡/B 🫕/x.md'
		]);
	});

	it('deletes a folder: its notes go to the recycle bin one by one, and come back', async () => {
		const site = siteScope(me);
		await ws.writeNote(site, 'Viagem/Roteiro.md', 'Porto');
		await ws.writeNote(site, 'Viagem/Dias/Um.md', 'chegada');
		await ws.createFolder(site, 'Viagem/Fotos');
		expect(await ws.deleteFolder(site, 'Viagem')).toEqual({
			path: 'Viagem',
			deleted: ['Viagem/Dias/Um.md', 'Viagem/Roteiro.md'],
			returned: []
		});
		expect(await paths(me)).toEqual([]);
		expect((await ws.listFolders(site)).map((f) => f.path)).toEqual([]);
		const trash = await listTrash(me);
		expect(trash.map((t) => t.path).sort()).toEqual(['Viagem/Dias/Um.md', 'Viagem/Roteiro.md']);
		const deletes = await db
			.select()
			.from(noteVersion)
			.where(and(eq(noteVersion.kind, 'delete'), eq(noteVersion.actorUserId, me)));
		expect(deletes).toHaveLength(2);
		await restoreFromTrash(me, trash.find((t) => t.path === 'Viagem/Dias/Um.md')!.id);
		expect((await ws.readNote(site, 'Viagem/Dias/Um.md')).content).toBe('chegada');
	});

	it('keeps a folder that is or holds a private, protected or shared folder', async () => {
		const site = siteScope(me);
		await ws.writeNote(site, 'Segredos/Cofre/a.md', 'x');
		await ws.writeNote(site, 'Regras/b.md', 'x');
		await ws.writeNote(site, 'Equipa/c.md', 'x');
		await service.setFolderFlags(me, 'Segredos/Cofre', { isPrivate: true });
		await service.setFolderFlags(me, 'Regras', { isProtected: true });
		const friend = await createUser('Rui');
		await shareAccepted({
			ownerId: me,
			folderId: await folderId(me, 'Equipa'),
			email: await emailOf(friend),
			access: 'read'
		});
		for (const [path, reason] of [
			['Segredos', 'marked'],
			['Regras', 'marked'],
			['Equipa', 'shared']
		] as const) {
			expect(await refused(ws.deleteFolder(site, path))).toEqual({ code: 'forbidden', reason });
		}
		expect(await paths(me)).toHaveLength(3);
		// Renaming keeps marks and shares, so it is allowed.
		await ws.renameFolder(site, 'Equipa', 'Equipa 2');
		expect((await ws.listFolders(siteScope(friend))).map((f) => f.path)).toContain('@Equipa 2');
	});

	it('lets the person change a protected note on the site, never an agent', async () => {
		const site = siteScope(me);
		await ws.writeNote(site, 'Leis.md', 'x');
		await service.setNoteProtected(me, 'Leis.md', true);
		const agent = { ...site, agent: true, connectionId: null };
		expect(await ws.canChangeNote(site, 'Leis.md')).toBe(true);
		expect(await ws.canChangeNote(agent, 'Leis.md')).toBe(false);
		expect(await refused(ws.moveNote(agent, 'Leis.md', 'Leis2.md'))).toEqual({
			code: 'read_only',
			reason: 'protected'
		});
		await ws.moveNote(site, 'Leis.md', 'Arquivo/Leis.md');
		await ws.deleteFolder(site, 'Arquivo');
		expect(await paths(me)).toEqual([]);
	});

	it('refuses a new note at the plan limit and never blocks renaming, moving or deleting', async () => {
		setPlansConfigForTests({
			...config,
			plans: { ...config.plans, free: { ...config.plans.free, notes: 3 } }
		});
		const site = siteScope(me);
		for (const n of ['a', 'b', 'c']) await ws.writeNote(site, `Cheio/${n}.md`, n);
		const err = await ws
			.writeNote(site, 'Cheio/d.md', '', { expectedVersion: 0 })
			.catch((e: unknown) => e);
		expect(err).toBeInstanceOf(LimitError);
		expect(actionError(err, false)).toEqual({ code: 'limit', max: 3 });
		expect(actionError(err, true)).toEqual({ code: 'limit_shared', max: 3 });
		// Folders are not notes.
		await ws.createFolder(site, 'Novo');
		await ws.moveNote(site, 'Cheio/a.md', 'Novo/a.md');
		await ws.renameFolder(site, 'Cheio', 'Pleno');
		await ws.deleteFolder(site, 'Pleno');
		expect(await paths(me)).toEqual(['Novo/a.md']);
		await ws.writeNote(site, 'Novo/d.md', '', { expectedVersion: 0 });
	});
});

describe('a folder shared with the person', () => {
	let owner: string;
	let friend: string;

	async function shareProjetos(access: 'read' | 'write') {
		await shareAccepted({
			ownerId: owner,
			folderId: await folderId(owner, 'Projetos'),
			email: await emailOf(friend),
			access
		});
	}

	beforeEach(async () => {
		owner = await createUser('Ana');
		friend = await createUser('Rui');
		const site = siteScope(owner);
		await service.writeNote(site, 'Projetos/Menu.md', 'bacalhau');
		await service.writeNote(site, 'Projetos/Obra/Plano.md', '[[Projetos/Menu]]');
	});

	it('with read access refuses every change and offers no folder for new notes', async () => {
		await shareProjetos('read');
		const site = siteScope(friend);
		const access = { code: 'read_only', reason: 'access' };
		expect(await refused(ws.writeNote(site, '@Projetos/Nova', '', { expectedVersion: 0 }))).toEqual(
			access
		);
		expect(await refused(ws.createFolder(site, '@Projetos/Nova'))).toEqual(access);
		expect(await refused(ws.moveNote(site, '@Projetos/Menu.md', '@Projetos/Ementa.md'))).toEqual(
			access
		);
		expect(await refused(ws.deleteNote(site, '@Projetos/Menu.md'))).toEqual(access);
		expect(await refused(ws.renameFolder(site, '@Projetos/Obra', '@Projetos/Casa'))).toEqual(
			access
		);
		expect(await refused(ws.deleteFolder(site, '@Projetos/Obra'))).toEqual(access);
		expect(await ws.canChangeNote(site, '@Projetos/Menu.md')).toBe(false);
		expect(creatableFolders(await ws.listFolders(site))).toEqual([]);
	});

	it('with write access works in the owner notebook, and deleted notes go to the owner bin', async () => {
		await shareProjetos('write');
		const site = siteScope(friend);
		expect(creatableFolders(await ws.listFolders(site))).toEqual(['@Projetos', '@Projetos/Obra']);
		await ws.writeNote(site, '@Projetos/Obra/Nova', '', { expectedVersion: 0 });
		await ws.createFolder(site, '@Projetos/Ideias');
		const moved = await ws.moveNote(site, '@Projetos/Menu.md', '@Projetos/Ideias/Ementa.md');
		expect(moved.updatedLinks).toEqual(['@Projetos/Obra/Plano.md']);
		const renamed = await ws.renameFolder(site, '@Projetos/Obra', '@Projetos/Casa');
		expect(renamed).toMatchObject({ to: '@Projetos/Casa', moved: 2 });
		expect(await ws.binOf(site, '@Projetos/Casa')).toBe('share');
		await ws.deleteFolder(site, '@Projetos/Casa');
		const bin = await listTrash(owner);
		expect(bin.map((t) => [t.path, t.deletedById])).toEqual(
			expect.arrayContaining([
				['Projetos/Casa/Plano.md', friend],
				['Projetos/Casa/Nova.md', friend]
			])
		);
		expect(await listTrash(friend)).toEqual([]);
	});

	it('never renames or deletes the shared folder itself, nor moves notes out of it', async () => {
		await shareProjetos('write');
		const site = siteScope(friend);
		const root = { code: 'forbidden', reason: 'mount_root' };
		expect(await refused(ws.renameFolder(site, '@Projetos', '@Outro'))).toMatchObject({
			code: 'not_found'
		});
		await ws.createFolder(site, 'Meu');
		expect(await refused(ws.deleteFolder(site, '@Projetos'))).toEqual(root);
		expect(await refused(ws.renameFolder(site, '@Projetos/Obra', 'Meu/Obra'))).toEqual({
			code: 'invalid_request',
			reason: 'across'
		});
		expect(await refused(ws.moveNote(site, '@Projetos/Menu.md', 'Menu.md'))).toEqual({
			code: 'invalid_request',
			reason: 'across'
		});
		expect(actionError(new NoteError('invalid_request', 'x', 'across'), true)).toEqual({
			code: 'across'
		});
	});

	it('keeps the owner protected notes and private folders out of a recipient change', async () => {
		await shareProjetos('write');
		await service.setNoteProtected(owner, 'Projetos/Obra/Plano.md', true);
		await service.writeNote(siteScope(owner), 'Projetos/Diário/hoje.md', 'secreto');
		await service.setFolderFlags(owner, 'Projetos/Diário', { isPrivate: true });
		const site = siteScope(friend);
		expect(await ws.canChangeNote(site, '@Projetos/Obra/Plano.md')).toBe(false);
		expect(await refused(ws.renameFolder(site, '@Projetos/Obra', '@Projetos/Casa'))).toEqual({
			code: 'read_only',
			reason: 'protected'
		});
		expect(await refused(ws.deleteFolder(site, '@Projetos/Obra'))).toEqual({
			code: 'read_only',
			reason: 'protected'
		});
		// The private folder stays invisible: it cannot be found, let alone changed.
		expect(await refused(ws.deleteFolder(site, '@Projetos/Diário'))).toMatchObject({
			code: 'not_found'
		});
		// Nothing moved.
		expect(await paths(owner)).toContain('Projetos/Obra/Plano.md');
	});

	it('refuses a folder change that would carry a hidden private sub-folder along', async () => {
		await shareProjetos('write');
		await service.writeNote(siteScope(owner), 'Projetos/Obra/Cofre/x.md', 'x');
		await service.setFolderFlags(owner, 'Projetos/Obra/Cofre', { isPrivate: true });
		const site = siteScope(friend);
		const hidden = { code: 'read_only', reason: 'hidden' };
		expect(await refused(ws.renameFolder(site, '@Projetos/Obra', '@Projetos/Casa'))).toEqual(
			hidden
		);
		expect(await refused(ws.deleteFolder(site, '@Projetos/Obra'))).toEqual(hidden);
	});

	it('keeps the skills of the shared folder for its owner', async () => {
		await shareProjetos('write');
		await service.writeNote(siteScope(owner), 'Projetos/Skills/tom.md', 'formal');
		const site = siteScope(friend);
		const locked = { code: 'read_only', reason: 'skills_share' };
		expect(
			await refused(ws.writeNote(site, '@Projetos/Skills/nova', '', { expectedVersion: 0 }))
		).toEqual(locked);
		expect(await refused(ws.createFolder(site, '@Projetos/Obra/Skills'))).toEqual(locked);
		expect(await refused(ws.renameFolder(site, '@Projetos/Skills', '@Projetos/Regras'))).toEqual(
			locked
		);
		expect(await refused(ws.renameFolder(site, '@Projetos/Obra', '@Projetos/Skills'))).toEqual(
			locked
		);
		expect(await refused(ws.deleteFolder(site, '@Projetos/Skills'))).toEqual(locked);
		expect(creatableFolders(await ws.listFolders(site))).not.toContain('@Projetos/Skills');
	});

	it('keeps the playbook of the shared folder for its owner, with the skills’ refusal', async () => {
		await shareProjetos('write');
		const site = siteScope(friend);
		const locked = { code: 'read_only', reason: 'skills_share' };
		const created = ws.writeNote(site, '@Projetos/Playbook', '', { expectedVersion: 0 });
		const err = await created.catch((e: unknown) => e);
		expect(err).toMatchObject(locked);
		expect(actionError(err, true)).toEqual({ code: 'skills_share' });
		await service.writeNote(siteScope(owner), 'Projetos/Playbook.md', 'Read [[Obra]].');
		expect(await ws.canChangeNote(site, '@Projetos/Playbook.md')).toBe(false);
		expect(await refused(ws.moveNote(site, '@Projetos/Playbook.md', '@Projetos/Lista.md'))).toEqual(
			locked
		);
		expect(await refused(ws.deleteNote(site, '@Projetos/Playbook.md'))).toEqual(locked);
		// Other notes and the folder itself stay open to the recipient.
		expect(creatableFolders(await ws.listFolders(site))).toContain('@Projetos');
		await ws.writeNote(site, '@Projetos/Lista', '', { expectedVersion: 0 });
		expect(await ws.canChangeNote(site, '@Projetos/Lista.md')).toBe(true);
		expect(await refused(ws.moveNote(site, '@Projetos/Lista.md', '@Projetos/playbook.md'))).toEqual(
			locked
		);
	});
});

describe('a team space', () => {
	async function teamWithMember() {
		const admin = await createUser('Admin');
		await createTeam({
			creatorId: admin,
			name: `Equipa ${Math.random().toString(36).slice(2, 7)}`,
			trial: true
		});
		const member = await createUser('Membro');
		const { invitation } = await inviteMember(admin, await emailOf(member));
		await acceptInvitation(member, invitation.id);
		const view = (await teamFor(admin))!;
		return { admin, member, mount: `@${view.mount}`, teamId: view.id };
	}

	it('lets members manage notes and folders, and only admins the team skills', async () => {
		const { admin, member, mount } = await teamWithMember();
		const m = siteScope(member);
		const a = siteScope(admin);
		await ws.writeNote(m, `${mount}/Clientes/Acme`, '', { expectedVersion: 0 });
		await ws.renameFolder(m, `${mount}/Clientes`, `${mount}/Contas`);
		expect(await ws.binOf(m, `${mount}/Contas/Acme.md`)).toBe('team');
		await ws.writeNote(a, `${mount}/Skills/propostas.md`, 'regras');

		const locked = { code: 'read_only', reason: 'skills_team' };
		expect(
			await refused(ws.writeNote(m, `${mount}/Skills/minha`, '', { expectedVersion: 0 }))
		).toEqual(locked);
		expect(await refused(ws.renameFolder(m, `${mount}/Skills`, `${mount}/Regras`))).toEqual(locked);
		expect(await refused(ws.deleteFolder(m, `${mount}/Skills`))).toEqual(locked);
		expect(
			await refused(ws.moveNote(m, `${mount}/Contas/Acme.md`, `${mount}/Skills/Acme.md`))
		).toEqual(locked);
		expect(creatableFolders(await ws.listFolders(m))).not.toContain(`${mount}/Skills`);
		expect(await refused(ws.deleteFolder(m, mount))).toEqual({
			code: 'forbidden',
			reason: 'mount_root'
		});

		// Admins change the team skills like any note.
		expect(creatableFolders(await ws.listFolders(a))).toContain(`${mount}/Skills`);
		await ws.renameFolder(a, `${mount}/Skills`, `${mount}/Contas/Skills`);
		await ws.deleteFolder(a, `${mount}/Contas`);
		expect((await ws.listNotes(a, { folder: mount })).map((n) => n.path)).toEqual([]);
	});

	it('is read-only for everyone once the trial ends, deleting included', async () => {
		const { admin, member, mount, teamId } = await teamWithMember();
		await ws.writeNote(siteScope(member), `${mount}/Pasta/nota.md`, 'x');
		await db
			.update(team)
			.set({ trialEndsAt: new Date(Date.now() - 1000) })
			.where(eq(team.id, teamId));
		await closeEndedTrials();
		for (const who of [member, admin]) {
			const s = siteScope(who);
			const access = { code: 'read_only', reason: 'access' };
			expect(await refused(ws.writeNote(s, `${mount}/n`, '', { expectedVersion: 0 }))).toEqual(
				access
			);
			expect(await refused(ws.renameFolder(s, `${mount}/Pasta`, `${mount}/Outra`))).toEqual(access);
			expect(await refused(ws.deleteFolder(s, `${mount}/Pasta`))).toEqual(access);
			expect(await refused(ws.deleteNote(s, `${mount}/Pasta/nota.md`))).toEqual(access);
			expect(creatableFolders(await ws.listFolders(s))).toEqual([]);
		}
		expect((await ws.readNote(siteScope(member), `${mount}/Pasta/nota.md`)).content).toBe('x');
	});
});
