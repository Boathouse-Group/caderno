import { and, eq, ne, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { db } from '#lib/server/db/index.ts';
import { folder, note, share, user } from '#lib/server/db/schema.ts';
import { noteActionMessage } from '#lib/notes/actions.ts';
import { moveWarningKey } from '#lib/notes/folder-move.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import { createShare, ShareError } from '#lib/server/sharing/sharing.ts';
import { acceptInvitation, createTeam, inviteMember, teamFor } from '#lib/server/teams/teams.ts';
import { listTrash } from './history';
import { NoteError, siteScope, type NoteErrorReason } from './scope';
import * as service from './service';
import { actionError } from './site';
import * as ws from './workspace';

/*
 * Moving a folder into another folder on the site: the share rules, the warnings shown before
 * the person confirms, the path cap, mounts, and the links that follow the folder.
 */

const config: PlansConfig = {
	defaultPlan: 'free',
	plans: {
		free: {
			notes: null,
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

async function folderRow(userId: string, path: string) {
	const [row] = await db
		.select()
		.from(folder)
		.where(and(eq(folder.ownerId, userId), eq(folder.path, path)));
	return row;
}

const paths = async (userId: string) =>
	(await ws.listNotes(siteScope(userId))).map((n) => n.path).sort();

describe('moving one of the person’s own folders', () => {
	let me: string;
	let friend: string;
	beforeEach(async () => {
		me = await createUser('Ana');
		friend = await createUser('Rui');
	});

	async function shareWith(path: string, email: string) {
		if (!(await folderId(me, path))) await ws.createFolder(siteScope(me), path);
		return shareAccepted({
			ownerId: me,
			folderId: await folderId(me, path),
			email,
			access: 'read'
		});
	}

	it('takes its notes, sub-folders, ids and marks along, rewrites links, and touches the folder rows', async () => {
		const site = siteScope(me);
		await ws.writeNote(site, 'Casa/Obras.md', 'ver [[Casa/Sala/Cor]]');
		await ws.writeNote(site, 'Casa/Sala/Cor.md', 'azul');
		await ws.writeNote(site, 'Índice.md', '[[Casa/Obras]], [[Cor]] e [[Casa/Sala/Cor.md]]');
		await ws.createFolder(site, 'Arquivo/2026');
		await service.setFolderFlags(me, 'Casa/Sala', { isProtected: true });
		const before = await folderRow(me, 'Casa');
		const salaId = await folderId(me, 'Casa/Sala');

		const r = await ws.renameFolder(site, 'Casa', 'Arquivo/2026/Casa');
		expect(r).toMatchObject({ from: 'Casa', to: 'Arquivo/2026/Casa', moved: 2 });
		expect(r.updatedLinks).toEqual(['Arquivo/2026/Casa/Obras.md', 'Índice.md']);
		expect(await paths(me)).toEqual([
			'Arquivo/2026/Casa/Obras.md',
			'Arquivo/2026/Casa/Sala/Cor.md',
			'Índice.md'
		]);
		expect((await ws.readNote(site, 'Índice.md')).content).toBe(
			'[[Arquivo/2026/Casa/Obras]], [[Cor]] e [[Arquivo/2026/Casa/Sala/Cor.md]]'
		);
		expect((await ws.readNote(site, 'Arquivo/2026/Casa/Obras.md')).content).toBe(
			'ver [[Arquivo/2026/Casa/Sala/Cor]]'
		);
		expect(await folderId(me, 'Arquivo/2026/Casa/Sala')).toBe(salaId);
		const folders = await ws.listFolders(site);
		expect(folders.find((f) => f.path === 'Arquivo/2026/Casa/Sala')?.ownProtected).toBe(true);
		// The notes view reloads when a folder changes: the moved rows get a new `updated_at`.
		const after = await folderRow(me, 'Arquivo/2026/Casa');
		expect(after.id).toBe(before.id);
		expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
		// Back to the top of the notebook.
		await ws.renameFolder(site, 'Arquivo/2026/Casa', 'Casa');
		expect(await paths(me)).toContain('Casa/Obras.md');
	});

	it('refuses to put a shared folder, or a folder that holds one, inside a private folder', async () => {
		const site = siteScope(me);
		await ws.writeNote(site, 'Cofre/a.md', 'x');
		await service.setFolderFlags(me, 'Cofre', { isPrivate: true });
		await shareWith('Equipa', await emailOf(friend));
		await shareWith('Projetos/Obra', 'carla@example.test');
		const privateShare = { code: 'forbidden', reason: 'private_share' };
		expect(await refused(ws.renameFolder(site, 'Equipa', 'Cofre/Equipa'))).toEqual(privateShare);
		expect(await refused(ws.renameFolder(site, 'Projetos', 'Cofre/Fundo/Projetos'))).toEqual(
			privateShare
		);
		expect(actionError(new NoteError('forbidden', 'x', 'private_share'), false)).toEqual({
			code: 'private_share'
		});
		expect(noteActionMessage({ code: 'private_share' }, 'folder')).toBe(
			'A shared folder cannot go inside a private folder. Stop sharing it first.'
		);
		// Nothing moved, and a folder without shares goes in.
		expect((await ws.listFolders(siteScope(friend))).map((f) => f.path)).toContain('@Equipa');
		await ws.createFolder(site, 'Solta');
		await ws.renameFolder(site, 'Solta', 'Cofre/Solta');
		// A declined share gives nothing, so it does not stop the move.
		await ws.createFolder(site, 'Recusada');
		const declined = await createShare({
			ownerId: me,
			folderId: await folderId(me, 'Recusada'),
			email: 'dora@example.test',
			access: 'read'
		});
		await db.update(share).set({ status: 'declined' }).where(eq(share.id, declined.share.id));
		await ws.renameFolder(site, 'Recusada', 'Cofre/Recusada');
	});

	it('refuses a move that nests two shares with the same person, and allows it for different people', async () => {
		const site = siteScope(me);
		const rui = await emailOf(friend);
		await shareWith('Clientes', rui);
		await shareWith('Obras', rui);
		await shareWith('Casa/Sala', rui);
		await shareWith('Ementas', 'carla@example.test');
		const overlap = { code: 'forbidden', reason: 'share_overlap' };
		expect(await refused(ws.renameFolder(site, 'Obras', 'Clientes/Obras'))).toEqual(overlap);
		// A folder that holds a share with the same person.
		expect(await refused(ws.renameFolder(site, 'Casa', 'Clientes/Casa'))).toEqual(overlap);
		expect(noteActionMessage({ code: 'share_overlap' }, 'folder')).toBe(
			'This folder and the folder you chose are shared with the same person. Stop one of the shares first.'
		);
		await ws.renameFolder(site, 'Ementas', 'Clientes/Ementas');
		expect(await paths(me)).toEqual([]);
		expect((await ws.listFolders(site)).map((f) => f.path)).toContain('Clientes/Ementas');
	});

	it('warns when the folder leaves a private folder or goes into a shared one', async () => {
		const site = siteScope(me);
		await ws.createFolder(site, 'Pessoal/Diário/Notas');
		await ws.createFolder(site, 'Pessoal/Outra');
		await ws.createFolder(site, 'Segredo/Dentro');
		await service.setFolderFlags(me, 'Pessoal', { isPrivate: true });
		await service.setFolderFlags(me, 'Segredo', { isPrivate: true });
		await shareWith('Partilha/Equipa', await emailOf(friend));
		await shareWith('Partilha', 'carla@example.test');
		await ws.createFolder(site, 'Partilha/Equipa/Fundo');

		const w = await ws.folderMoveWarnings(site, 'Pessoal/Diário', [
			'',
			'Pessoal',
			'Pessoal/Outra',
			'Segredo',
			'Partilha',
			'Partilha/Equipa/Fundo'
		]);
		expect(w['']).toEqual({ leavesPrivate: true, intoShare: null });
		expect(w['Pessoal/Outra']).toEqual({ leavesPrivate: false, intoShare: null });
		expect(w['Segredo']).toEqual({ leavesPrivate: false, intoShare: null });
		expect(w['Partilha']).toEqual({ leavesPrivate: true, intoShare: 'Partilha' });
		// The innermost shared folder names the people who will see it.
		expect(w['Partilha/Equipa/Fundo']).toEqual({ leavesPrivate: true, intoShare: 'Equipa' });
		expect(moveWarningKey(w['Pessoal'])).toBe('');
		expect(moveWarningKey(w['Partilha'])).not.toBe('');

		// A private folder keeps its own mark wherever it goes; a move inside a share says nothing.
		await service.setFolderFlags(me, 'Pessoal/Diário', { isPrivate: true });
		expect((await ws.folderMoveWarnings(site, 'Pessoal/Diário', ['']))['']).toEqual({
			leavesPrivate: false,
			intoShare: null
		});
		const inShare = await ws.folderMoveWarnings(site, 'Partilha/Equipa/Fundo', ['Partilha']);
		expect(inShare['Partilha']).toEqual({ leavesPrivate: false, intoShare: null });
	});

	it('refuses a move that takes a path past the cap, counting the notes in the recycle bin', async () => {
		const site = siteScope(me);
		const long = 'x'.repeat(505);
		await ws.writeNote(site, `A/${long}.md`, 'x');
		const tooLong = { code: 'invalid_path', reason: 'too_long' };
		expect(await refused(ws.renameFolder(site, 'A', 'Longe/Daqui/A'))).toEqual(tooLong);
		await ws.renameFolder(site, 'A', 'Lá/A');
		expect(await paths(me)).toEqual([`Lá/A/${long}.md`]);

		await ws.writeNote(site, `B/${long}.md`, 'x');
		await ws.writeNote(site, 'B/curta.md', 'x');
		await ws.deleteNote(site, `B/${long}.md`);
		expect(await refused(ws.renameFolder(site, 'B', 'Longe/Daqui/B'))).toEqual(tooLong);
		expect((await listTrash(me)).map((t) => t.path)).toEqual([`B/${long}.md`]);

		// The new path itself over the cap.
		await ws.createFolder(site, 'C');
		expect(
			await refused(ws.renameFolder(site, 'C', `${'p'.repeat(400)}/${'n'.repeat(200)}`))
		).toEqual(tooLong);
		expect(actionError(new NoteError('invalid_path', 'x', 'too_long'), false)).toEqual({
			code: 'too_long'
		});
		expect(noteActionMessage({ code: 'too_long' }, 'folder')).toBe(
			'In that place the path gets too long. Choose a folder higher up.'
		);
	});
});

describe('moving a folder inside a mount', () => {
	it('moves inside a shared folder, never out of it, and nests no shares of the owner', async () => {
		const owner = await createUser('Ana');
		const friend = await createUser('Rui');
		const site = siteScope(owner);
		await service.writeNote(site, 'Projetos/Obra/Plano.md', 'x');
		await service.writeNote(site, 'Projetos/Menu.md', 'ver [[Projetos/Obra/Plano]]');
		await service.createFolder(site, 'Projetos/Arquivo');
		await service.createFolder(site, 'Projetos/Clientes/Acme');
		await service.createFolder(site, 'Projetos/Fornecedores');
		await shareAccepted({
			ownerId: owner,
			folderId: await folderId(owner, 'Projetos'),
			email: await emailOf(friend),
			access: 'write'
		});
		for (const path of ['Projetos/Clientes', 'Projetos/Fornecedores']) {
			await createShare({
				ownerId: owner,
				folderId: await folderId(owner, path),
				email: 'carla@example.test',
				access: 'read'
			});
		}

		const rui = siteScope(friend);
		const r = await ws.renameFolder(rui, '@Projetos/Obra', '@Projetos/Arquivo/Obra');
		expect(r).toMatchObject({ from: '@Projetos/Obra', to: '@Projetos/Arquivo/Obra', moved: 1 });
		expect(r.updatedLinks).toEqual(['@Projetos/Menu.md']);
		expect((await service.readNote(site, 'Projetos/Menu.md')).content).toBe(
			'ver [[Projetos/Arquivo/Obra/Plano]]'
		);
		// Back up to the shared folder itself.
		await ws.renameFolder(rui, '@Projetos/Arquivo/Obra', '@Projetos/Obra');

		// Two shares of the owner with someone else: refused without saying why.
		expect(
			await refused(ws.renameFolder(rui, '@Projetos/Fornecedores', '@Projetos/Clientes/F'))
		).toEqual({ code: 'read_only', reason: 'hidden' });
		await ws.createFolder(rui, 'Meu');
		expect(await refused(ws.renameFolder(rui, '@Projetos/Obra', 'Meu/Obra'))).toEqual({
			code: 'invalid_request',
			reason: 'across'
		});
		expect(await refused(ws.renameFolder(rui, 'Meu', '@Projetos/Meu'))).toEqual({
			code: 'invalid_request',
			reason: 'across'
		});
		// No warnings inside a mount: the owner's marks and other shares stay unknown.
		expect(await ws.folderMoveWarnings(rui, '@Projetos/Obra', ['@Projetos/Clientes'])).toEqual({});
	});

	it('moves inside a team space', async () => {
		const admin = await createUser('Admin');
		await createTeam({
			creatorId: admin,
			name: `Equipa ${Math.random().toString(36).slice(2, 7)}`,
			trial: true
		});
		const member = await createUser('Membro');
		const { invitation } = await inviteMember(admin, await emailOf(member));
		await acceptInvitation(member, invitation.id);
		const mount = `@${(await teamFor(admin))!.mount}`;
		const m = siteScope(member);
		await ws.writeNote(m, `${mount}/Clientes/Acme`, '', { expectedVersion: 0 });
		await ws.createFolder(m, `${mount}/Arquivo`);
		const r = await ws.renameFolder(m, `${mount}/Clientes`, `${mount}/Arquivo/Clientes`);
		expect(r).toMatchObject({ to: `${mount}/Arquivo/Clientes`, moved: 1 });
		expect((await ws.listNotes(m, { folder: mount })).map((n) => n.path)).toEqual([
			`${mount}/Arquivo/Clientes/Acme.md`
		]);
		await ws.createFolder(m, 'Meu');
		expect(await refused(ws.renameFolder(m, `${mount}/Arquivo`, 'Meu/Arquivo'))).toEqual({
			code: 'invalid_request',
			reason: 'across'
		});
	});
});

/*
 * A folder move and a new share of the same owner at the same moment. Each test stops the
 * first one after its checks, on a row lock the test holds, starts the second one, and then
 * lets the first one go on: the second one must see what the first one did.
 */
describe('a folder move and a new share at the same moment', () => {
	let me: string;
	let rui: string;
	beforeEach(async () => {
		me = await createUser('Ana');
		rui = await emailOf(await createUser('Rui'));
		const site = siteScope(me);
		await ws.writeNote(site, 'Obra/Plano.md', 'x');
		await ws.writeNote(site, 'Indice.md', 'ver [[Obra/Plano]]');
		await ws.createFolder(site, 'Clientes');
		await createShare({
			ownerId: me,
			folderId: await folderId(me, 'Obra'),
			email: rui,
			access: 'read'
		});
	});

	/** Locks rows in a transaction of its own and keeps them until `release`. */
	async function hold(lock: (tx: service.Tx) => Promise<unknown>) {
		let locked!: () => void;
		const isLocked = new Promise<void>((resolve) => (locked = resolve));
		let release!: () => void;
		const released = new Promise<void>((resolve) => (release = resolve));
		const holder = db.transaction(async (tx) => {
			await lock(tx);
			locked();
			await released;
		});
		await isLocked;
		return async () => {
			release();
			await holder;
		};
	}

	/** A call that is running, with whether it has ended and how. */
	function start<T>(run: Promise<T>) {
		const call = {
			done: false,
			result: run.then(
				(value) => ({ ok: true as const, value }),
				(error: unknown) => ({ ok: false as const, error })
			)
		};
		void call.result.then(() => (call.done = true));
		return call;
	}

	/** How many sessions of the test database wait for a lock. */
	async function waiting(): Promise<number> {
		const [row] = await db.execute<{ n: number }>(
			sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`
		);
		return row.n;
	}

	async function until(condition: () => Promise<boolean>): Promise<void> {
		const deadline = Date.now() + 5000;
		while (!(await condition())) {
			if (Date.now() > deadline) throw new Error('timed out');
			await new Promise((resolve) => setTimeout(resolve, 20));
		}
	}

	/** The owner's folders shared with someone who also has a folder inside them. */
	async function nested(): Promise<string[]> {
		const rows = await db
			.select({ email: share.granteeEmail, path: folder.path })
			.from(share)
			.innerJoin(folder, eq(folder.id, share.folderId))
			.where(and(eq(share.ownerId, me), ne(share.status, 'declined')));
		return rows
			.filter((a) => rows.some((b) => b.email === a.email && b.path.startsWith(`${a.path}/`)))
			.map((a) => a.path);
	}

	it('refuses a share made while a move waits to commit', async () => {
		const clientes = await folderId(me, 'Clientes');
		// The move rewrites the link in Indice.md, so it waits there, after its checks.
		const release = await hold((tx) =>
			tx
				.select()
				.from(note)
				.where(and(eq(note.ownerId, me), eq(note.path, 'Indice.md')))
				.for('update')
		);
		const move = start(ws.renameFolder(siteScope(me), 'Obra', 'Clientes/Obra'));
		await until(async () => (await waiting()) === 1);
		const shared = start(
			createShare({ ownerId: me, folderId: clientes, email: rui, access: 'read' })
		);
		await until(async () => shared.done || (await waiting()) === 2);
		await release();

		expect(await move.result).toMatchObject({ ok: true });
		const refusal = await shared.result;
		expect(refusal.ok).toBe(false);
		expect(!refusal.ok && refusal.error instanceof ShareError && refusal.error.code).toBe(
			'overlap'
		);
		expect(await nested()).toEqual([]);
	});

	it('refuses a move made while a share waits to commit', async () => {
		const clientes = await folderId(me, 'Clientes');
		// The new share refers to the folder row, so it waits there, after its checks.
		const release = await hold((tx) =>
			tx.select().from(folder).where(eq(folder.id, clientes)).for('update')
		);
		const shared = start(
			createShare({ ownerId: me, folderId: clientes, email: rui, access: 'read' })
		);
		await until(async () => (await waiting()) === 1);
		const move = start(ws.renameFolder(siteScope(me), 'Obra', 'Clientes/Obra'));
		await until(async () => move.done || (await waiting()) === 2);
		await release();

		expect(await shared.result).toMatchObject({ ok: true });
		const refusal = await move.result;
		expect(refusal.ok).toBe(false);
		expect(
			!refusal.ok &&
				refusal.error instanceof NoteError && [refusal.error.code, refusal.error.reason]
		).toEqual(['forbidden', 'share_overlap']);
		expect(await nested()).toEqual([]);
	});
});
