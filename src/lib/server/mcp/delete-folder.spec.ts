import { and, eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { folder, note, noteVersion, user } from '#lib/server/db/schema.ts';
import { listTrash } from '#lib/server/notes/history.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import { acceptInvitation, createTeam, inviteMember, teamFor } from '#lib/server/teams/teams.ts';
import { buildMcpServer, FOLDER_KEPT, MAX_LISTED_NOTES } from './server';

type Result = { text: string; structured: Record<string, unknown> | undefined; isError: boolean };

const KEPT = `read_only: ${FOLDER_KEPT}`;

let me: string;
let site: Scope;

function agent(userId = me, overrides: Partial<Scope> = {}): Scope {
	return {
		userId,
		connectionId: null,
		canWrite: true,
		folderPaths: null,
		agent: true,
		...overrides
	};
}

/** Calls delete_folder through a connected MCP client, as an assistant would. */
async function deleteFolder(
	scope: Scope,
	args: { path: string; recursive?: boolean }
): Promise<Result> {
	const server = buildMcpServer(scope, []);
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	const client = new Client({ name: 'delete-folder-test', version: '1.0.0' });
	await client.connect(clientSide);
	try {
		const r = await client.callTool({ name: 'delete_folder', arguments: args });
		const [first] = r.content as { type: string; text: string }[];
		return {
			text: first.text,
			structured: r.structuredContent as Record<string, unknown> | undefined,
			isError: r.isError === true
		};
	} finally {
		await client.close();
		await server.close();
	}
}

/** Every live note with its version, and every folder, of a notebook. */
async function contents(userId: string) {
	const notes = await db
		.select({ path: note.path, version: note.version, deletedAt: note.deletedAt })
		.from(note)
		.where(eq(note.ownerId, userId));
	const folders = await db
		.select({ path: folder.path })
		.from(folder)
		.where(eq(folder.ownerId, userId));
	return {
		notes: notes
			.filter((n) => n.deletedAt === null)
			.map((n) => `${n.path} v${n.version}`)
			.sort(),
		folders: folders.map((f) => f.path).sort()
	};
}

/** Calls the tool with and without `recursive`: the same refusal, and nothing changes. */
async function refusedBothWays(scope: Scope, path: string, owner = me): Promise<string> {
	const before = await contents(owner);
	const plain = await deleteFolder(scope, { path });
	const recursive = await deleteFolder(scope, { path, recursive: true });
	expect(plain.isError).toBe(true);
	expect(recursive).toEqual(plain);
	expect(await contents(owner)).toEqual(before);
	expect(await listTrash(owner)).toEqual([]);
	return plain.text;
}

async function shareWith(friend: string, path: string, access: 'read' | 'write') {
	const [{ email }] = await db.select({ email: user.email }).from(user).where(eq(user.id, friend));
	const [folderId] = await service.folderIdsByPath(me, [path]);
	await shareAccepted({ ownerId: me, folderId, email, access });
}

beforeEach(async () => {
	me = await createUser('Ana');
	site = siteScope(me);
});

describe('delete_folder in the own notebook', () => {
	it('deletes an empty folder and nothing around it', async () => {
		await service.createFolder(site, 'Obra/Vazia');
		const r = await deleteFolder(agent(), { path: 'Obra/Vazia/' });
		expect(r).toEqual({
			isError: false,
			text: 'Deleted the folder Obra/Vazia.',
			structured: {
				path: 'Obra/Vazia',
				deleted: 0,
				notes: [],
				text: 'Deleted the folder Obra/Vazia.'
			}
		});
		// The folder above is empty now, and stays.
		expect((await contents(me)).folders).toEqual(['Obra']);
	});

	it('keeps a folder when its last note leaves, and then counts it as empty', async () => {
		await service.writeNote(site, 'Obra/Plano.md', 'x');
		await service.writeNote(site, 'Obra/Velha.md', 'x');
		await service.deleteNote(agent(), 'Obra/Velha.md');
		await service.moveNote(agent(), 'Obra/Plano.md', 'Plano.md');
		expect((await contents(me)).folders).toEqual(['Obra']);
		expect((await deleteFolder(agent(), { path: 'Obra' })).text).toBe('Deleted the folder Obra.');
		expect((await listTrash(me)).map((t) => t.path)).toEqual(['Obra/Velha.md']);
	});

	it('refuses a folder with content, with the count of every level, and changes nothing', async () => {
		await service.writeNote(site, 'Obra/Plano.md', 'x');
		await service.writeNote(site, 'Obra/Casa/Sala/Cor.md', 'x');
		await service.writeNote(site, 'Obra/Casa/Luz.md', 'x');
		await service.writeNote(site, 'Obras/Fora.md', 'x');
		const before = await contents(me);
		const r = await deleteFolder(agent(), { path: 'Obra' });
		expect(r.isError).toBe(true);
		expect(r.text).toBe(
			'invalid_request: The folder is not empty: it holds 3 notes and 2 sub-folders, counted at every level. Nothing was changed. recursive: true deletes them too, and the notes go to the recycle bin.'
		);
		expect(await contents(me)).toEqual(before);
		expect(await listTrash(me)).toEqual([]);

		expect(
			(await deleteFolder(agent(), { path: 'Obra/Casa/Sala', recursive: false })).text
		).toMatch('it holds 1 note and 0 sub-folders,');
		await service.createFolder(site, 'Vazias/Uma');
		expect((await deleteFolder(agent(), { path: 'Vazias' })).text).toMatch(
			'it holds 0 notes and 1 sub-folder,'
		);
	});

	it('with recursive sends every note to the recycle bin with a version each, and lists them', async () => {
		await service.writeNote(site, 'Obra/Plano.md', 'x');
		await service.writeNote(site, 'Obra/Casa/Cor.md', 'x');
		await service.createFolder(site, 'Obra/Vazia');
		await service.writeNote(site, 'Obras/Fora.md', 'x');
		const r = await deleteFolder(agent(), { path: 'Obra', recursive: true });
		expect(r.isError).toBe(false);
		const [first, begin, ...rest] = r.text.split('\n');
		expect(first).toBe('Deleted the folder Obra. Moved 2 notes to the recycle bin:');
		expect(begin).toMatch(/^<<<begin note list [0-9a-f]{16}>>>$/);
		expect(rest.slice(0, -1)).toEqual(['- Obra/Casa/Cor.md', '- Obra/Plano.md']);
		expect(r.structured).toEqual({
			path: 'Obra',
			deleted: 2,
			notes: ['Obra/Casa/Cor.md', 'Obra/Plano.md'],
			text: r.text
		});
		expect(await contents(me)).toEqual({ notes: ['Obras/Fora.md v1'], folders: ['Obras'] });
		expect((await listTrash(me)).map((t) => t.path).sort()).toEqual([
			'Obra/Casa/Cor.md',
			'Obra/Plano.md'
		]);
		const versions = await db
			.select({ path: noteVersion.path, version: noteVersion.version })
			.from(noteVersion)
			.where(and(eq(noteVersion.actorUserId, me), eq(noteVersion.kind, 'delete')));
		expect(versions.sort((a, b) => a.path.localeCompare(b.path))).toEqual([
			{ path: 'Obra/Casa/Cor.md', version: 2 },
			{ path: 'Obra/Plano.md', version: 2 }
		]);
	});

	it('lists at most as many notes as list_notes gives, and the count of all', async () => {
		const total = MAX_LISTED_NOTES + 1;
		await service.createFolder(site, 'Muitas');
		await db.insert(note).values(
			Array.from({ length: total }, (_, i) => ({
				ownerId: me,
				path: `Muitas/${String(i).padStart(4, '0')}.md`,
				content: 'x'
			}))
		);
		const r = await deleteFolder(agent(), { path: 'Muitas', recursive: true });
		expect(r.text.split('\n')[0]).toBe(
			'Deleted the folder Muitas. Moved 501 notes to the recycle bin. The first 500:'
		);
		expect(r.structured).toMatchObject({ deleted: total });
		expect(r.structured?.notes).toHaveLength(MAX_LISTED_NOTES);
		expect(await listTrash(me)).toHaveLength(total);
	}, 30_000);

	it('answers not_found for a folder that does not exist, and for a note', async () => {
		await service.writeNote(site, 'Plano.md', 'x');
		expect(await refusedBothWays(agent(), 'Nada')).toBe('not_found: Folder not found: "Nada"');
		expect(await refusedBothWays(agent(), 'Plano.md')).toBe(
			'not_found: Folder not found: "Plano.md"'
		);
		expect(await refusedBothWays(agent(), 'A/../B')).toBe(
			'invalid_path: Invalid folder path: "A/../B"'
		);
		expect(await refusedBothWays(agent(), '/')).toBe('invalid_path: Invalid folder path: "/"');
	});

	it('answers a private folder as missing, inside and out', async () => {
		await service.writeNote(site, 'Segredos/Cofre/a.md', 'x');
		await service.setFolderFlags(me, 'Segredos', { isPrivate: true });
		for (const path of ['Segredos', 'Segredos/Cofre', 'Segredos/Nada']) {
			expect(await refusedBothWays(agent(), path)).toBe(
				`not_found: Folder not found: ${JSON.stringify(path)}`
			);
		}
	});

	it('gives one refusal for a private, protected or shared folder inside, and for each mark', async () => {
		await service.createFolder(site, 'A/Privada');
		await service.setFolderFlags(me, 'A/Privada', { isPrivate: true });
		await service.createFolder(site, 'B/Protegida');
		await service.setFolderFlags(me, 'B/Protegida', { isProtected: true });
		await service.writeNote(site, 'C/Leis.md', 'x');
		await service.setNoteProtected(me, 'C/Leis.md', true);
		await service.createFolder(site, 'D/Partilhada');
		await shareWith(await createUser('Rui'), 'D/Partilhada', 'read');
		// Content the connection sees changes nothing in the answer: no count next to a hidden folder.
		await service.writeNote(site, 'A/Vista.md', 'x');
		for (const path of ['A', 'B', 'B/Protegida', 'C', 'D', 'D/Partilhada']) {
			expect(await refusedBothWays(agent(), path), path).toBe(KEPT);
		}
	});

	it('keeps a scoped connection inside its folders', async () => {
		await service.writeNote(site, 'Obra/Casa/Cor.md', 'x');
		await service.createFolder(site, 'Obra/Vazia');
		await service.createFolder(site, 'Fora/Vazia');
		const scoped = agent(me, { folderPaths: ['Obra/Casa', 'Obra/Vazia'] });
		// A folder outside, the folder above its own ones and a missing folder answer alike.
		for (const path of ['Fora', 'Fora/Vazia', 'Obra', 'Nada']) {
			expect(await refusedBothWays(scoped, path)).toBe(
				`not_found: Folder not found: ${JSON.stringify(path)}`
			);
		}
		expect((await deleteFolder(scoped, { path: 'Obra/Vazia' })).isError).toBe(false);
		await service.writeNote(site, 'Obra/Casa/Sala/Luz.md', 'x');
		const r = await deleteFolder(scoped, { path: 'Obra/Casa/Sala', recursive: true });
		expect(r.structured?.notes).toEqual(['Obra/Casa/Sala/Luz.md']);
		expect(await contents(me)).toEqual({
			notes: ['Obra/Casa/Cor.md v1'],
			folders: ['Fora', 'Fora/Vazia', 'Obra', 'Obra/Casa']
		});
	});

	it('does not exist for a read-only connection', async () => {
		await service.createFolder(site, 'Vazia');
		const call = deleteFolder(agent(me, { canWrite: false }), { path: 'Vazia' });
		await expect(
			call.then((r) => (r.isError ? Promise.reject(new Error(r.text)) : r))
		).rejects.toThrow(/delete_folder/);
		expect((await contents(me)).folders).toEqual(['Vazia']);
	});
});

describe('delete_folder in a shared folder', () => {
	let friend: string;
	beforeEach(async () => {
		friend = await createUser('Rui');
		await service.writeNote(site, 'Clientes/Segredo/Projetos/Obra/Plano.md', 'x');
		await service.writeNote(site, 'Clientes/Segredo/Projetos/Obra/Casa/Cor.md', 'x');
		await service.createFolder(site, 'Clientes/Segredo/Projetos/Vazia');
	});
	const ROOT = 'Clientes/Segredo/Projetos';

	it('works for a recipient with write access, in the paths of the mount', async () => {
		await shareWith(friend, ROOT, 'write');
		expect((await deleteFolder(agent(friend), { path: '@Projetos/Vazia' })).text).toBe(
			'Deleted the folder @Projetos/Vazia.'
		);
		const full = await deleteFolder(agent(friend), { path: '@Projetos/Obra' });
		expect(full.text).toMatch('it holds 2 notes and 1 sub-folder,');
		const r = await deleteFolder(agent(friend), { path: '@Projetos/Obra', recursive: true });
		expect(r.structured).toMatchObject({
			path: '@Projetos/Obra',
			notes: ['@Projetos/Obra/Casa/Cor.md', '@Projetos/Obra/Plano.md']
		});
		expect(r.text).not.toContain('Segredo');
		expect((await listTrash(me)).map((t) => t.deletedById)).toEqual([friend, friend]);
		expect(await listTrash(friend)).toEqual([]);
		expect((await contents(me)).folders).toEqual(['Clientes', 'Clientes/Segredo', ROOT]);
	});

	it('never shows a recipient the path of the folder in its owner notebook', async () => {
		await shareWith(friend, ROOT, 'write');
		expect(await refusedBothWays(agent(friend), '@Projetos/Nada')).toBe(
			'not_found: Folder not found: "@Projetos/Nada"'
		);
		expect(await refusedBothWays(agent(friend), '@Projetos/../x')).toBe(
			'invalid_path: Invalid folder path: "@Projetos/../x"'
		);
		await service.setNoteProtected(me, `${ROOT}/Obra/Plano.md`, true);
		expect(await refusedBothWays(agent(friend), '@Projetos/Obra')).toBe(KEPT);
		expect(await refusedBothWays(agent(friend), '@Outra/Obra')).toBe(
			'not_found: Folder not found: "@Outra/Obra"'
		);
	});

	it('hides the private and shared folders of the owner from a recipient', async () => {
		await shareWith(friend, ROOT, 'write');
		await service.setFolderFlags(me, `${ROOT}/Obra/Casa`, { isPrivate: true });
		expect(await refusedBothWays(agent(friend), '@Projetos/Obra')).toBe(KEPT);
		expect(await refusedBothWays(agent(friend), '@Projetos/Obra/Casa')).toBe(
			'not_found: Folder not found: "@Projetos/Obra/Casa"'
		);
		await service.createFolder(site, `${ROOT}/Outra/Dela`);
		await shareWith(await createUser('Eva'), `${ROOT}/Outra/Dela`, 'read');
		expect(await refusedBothWays(agent(friend), '@Projetos/Outra')).toBe(KEPT);
	});

	it('refuses a recipient with read access', async () => {
		await shareWith(friend, ROOT, 'read');
		for (const path of ['@Projetos/Vazia', '@Projetos/Obra']) {
			expect(await refusedBothWays(agent(friend), path)).toBe(
				'read_only: This connection can only read notes'
			);
		}
	});

	it('never deletes the root of the share from inside', async () => {
		await shareWith(friend, ROOT, 'write');
		expect(await refusedBothWays(agent(friend), '@Projetos')).toBe(
			'forbidden: A shared folder or a team space cannot be renamed or deleted from inside it'
		);
	});

	it('keeps the skills and the playbooks of the share for its owner', async () => {
		await service.writeNote(site, `${ROOT}/Skills/tom.md`, 'formal');
		await service.writeNote(site, `${ROOT}/Guia/Playbook.md`, 'x');
		await shareWith(friend, ROOT, 'write');
		expect(await refusedBothWays(agent(friend), '@Projetos/Skills')).toBe(KEPT);
		expect(await refusedBothWays(agent(friend), '@Projetos/Guia')).toBe(KEPT);
	});

	it('lets the owner delete a folder inside it, never the shared folder nor one above', async () => {
		await shareWith(friend, ROOT, 'write');
		expect(await refusedBothWays(agent(), ROOT)).toBe(KEPT);
		expect(await refusedBothWays(agent(), 'Clientes')).toBe(KEPT);
		const r = await deleteFolder(agent(), { path: `${ROOT}/Obra`, recursive: true });
		expect(r.structured).toMatchObject({ deleted: 2 });
	});

	it('is closed to a connection that does not have the share', async () => {
		await shareWith(friend, ROOT, 'write');
		const scoped = agent(friend, { folderPaths: [], sharedFolderIds: [] });
		expect(await refusedBothWays(scoped, '@Projetos/Vazia')).toBe(
			'not_found: Folder not found: "@Projetos/Vazia"'
		);
	});
});

describe('delete_folder in a team space', () => {
	it('works for a member, except on the skills and the space itself', async () => {
		await createTeam({
			creatorId: me,
			name: `Equipa ${Math.random().toString(36).slice(2, 7)}`,
			trial: true
		});
		const member = await createUser('Eva');
		const [{ email }] = await db
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, member));
		const { invitation } = await inviteMember(me, email);
		await acceptInvitation(member, invitation.id);
		const mount = `@${(await teamFor(me))!.mount}`;
		const { writeNote, listNotes } = await import('#lib/server/notes/workspace.ts');
		await writeNote(site, `${mount}/Skills/tom.md`, 'formal');
		await writeNote(site, `${mount}/Contas/Acme.md`, 'x');

		const skills = await deleteFolder(agent(member), { path: `${mount}/Skills`, recursive: true });
		expect(skills.text).toBe(KEPT);
		const root = await deleteFolder(agent(member), { path: mount, recursive: true });
		expect(root.text).toMatch(/^forbidden: /);
		expect((await listNotes(site, { folder: mount })).map((n) => n.path).sort()).toEqual([
			`${mount}/Contas/Acme.md`,
			`${mount}/Skills/tom.md`
		]);

		const r = await deleteFolder(agent(member), { path: `${mount}/Contas`, recursive: true });
		expect(r.structured).toMatchObject({ notes: [`${mount}/Contas/Acme.md`] });
		// An admin changes the team skills like any note.
		const own = await deleteFolder(agent(), { path: `${mount}/Skills`, recursive: true });
		expect(own.isError).toBe(false);
	});
});

describe('delete_folder without recursive, while a note is created in the folder', () => {
	/** Runs `change` in a transaction that stays open until the returned function commits it. */
	async function open(change: (tx: service.Tx) => Promise<unknown>) {
		let commit!: () => void;
		const committed = new Promise<void>((resolve) => (commit = resolve));
		let changed!: () => void;
		const isOpen = new Promise<void>((resolve) => (changed = resolve));
		const transaction = db.transaction(async (tx) => {
			await change(tx);
			changed();
			await committed;
		});
		await Promise.race([isOpen, transaction]);
		return async () => {
			commit();
			await transaction;
		};
	}

	it('never sends the note to the recycle bin, whatever the order', async () => {
		// The note is not committed yet when the delete runs.
		await service.createFolder(site, 'A');
		const commitNote = await open(async (tx) => {
			await service.ensureFolders(tx, me, 'A/Nova.md');
			await tx.insert(note).values({ ownerId: me, path: 'A/Nova.md', content: 'x' });
		});
		const first = await deleteFolder(agent(), { path: 'A' });
		await commitNote();
		expect(first.text).toBe('Deleted the folder A.');

		// The note arrives while the delete waits for the folder, before it reads the notes.
		await service.createFolder(site, 'B');
		const releaseFolder = await open((tx) =>
			tx
				.select()
				.from(folder)
				.where(and(eq(folder.ownerId, me), eq(folder.path, 'B')))
				.for('update')
		);
		const second = deleteFolder(agent(), { path: 'B' });
		await expect
			.poll(
				async () => {
					const [row] = await db.execute<{ n: number }>(
						sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`
					);
					return row.n;
				},
				{ timeout: 5000, interval: 20 }
			)
			.toBe(1);
		await service.writeNote(agent(), 'B/Nova.md', 'x');
		await releaseFolder();
		expect((await second).text).toMatch('it holds 1 note and 0 sub-folders,');

		// Both at once.
		await service.createFolder(site, 'C');
		await Promise.all([
			deleteFolder(agent(), { path: 'C' }),
			service.writeNote(agent(), 'C/Nova.md', 'x')
		]);

		expect((await contents(me)).notes).toEqual(['A/Nova.md v1', 'B/Nova.md v1', 'C/Nova.md v1']);
		expect(await listTrash(me)).toEqual([]);
	});
});
