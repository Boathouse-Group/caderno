import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { folder, note, share, team, teamMember, user } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import * as workspace from '#lib/server/notes/workspace.ts';
import { workerPool } from '#lib/server/render/note-render.ts';
import { RenderBusy } from '#lib/server/render/pool.ts';
import {
	acceptShareSkills,
	actInMount,
	mountsForScope,
	revokeShare
} from '#lib/server/sharing/sharing.ts';
import { listSkills, sharedSkills } from '#lib/server/skills/skills.ts';
import { acceptInvitation, createTeam, inviteMember } from '#lib/server/teams/teams.ts';
import { buildMcpServer, FOLDER_KEPT, READ_TOOLS, WRITE_TOOLS } from './server';

/** The owner's place of the mounted folder: no word of it is in a name the caller sees. */
const ROOT = 'Quimera/Zarolho/Magenta';
const OWNER_WORDS = /quimera|zarolho|magenta/i;
/** The mount, under a name the caller chose. */
const MOUNT = '@Obra';

type Tool = (typeof READ_TOOLS)[number] | (typeof WRITE_TOOLS)[number];
type Result = { text: string; isError: boolean; all: string };
type Call = (tool: string, args: object) => Promise<Result>;

function agent(userId: string): Scope {
	return { userId, connectionId: null, canWrite: true, folderPaths: null, agent: true };
}

/** Connects a client as `/mcp` does for this scope. */
async function withClient<T>(
	scope: Scope,
	fn: (call: Call, client: Client) => Promise<T>
): Promise<T> {
	const server = buildMcpServer(scope, await listSkills(scope), await mountsForScope(scope));
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	const client = new Client({ name: 'mount-paths-test', version: '1.0.0' });
	await client.connect(clientSide);
	try {
		return await fn(async (name, args) => {
			const r = await client.callTool({ name, arguments: args as Record<string, unknown> });
			const [first] = r.content as { type: string; text: string }[];
			return { text: first.text, isError: r.isError === true, all: JSON.stringify(r) };
		}, client);
	} finally {
		await client.close();
		await server.close();
	}
}

async function emailOf(id: string): Promise<string> {
	const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, id));
	return row.email;
}

/** The notes of the folder, in its owner's notebook at `root`, and what is marked there. */
async function fill(ownerId: string, root: string): Promise<void> {
	const site = siteScope(ownerId);
	const notes: Record<string, string> = {
		'Plano.md': '# Plano\n\nUsar carvalho.\n\n## Notas\n\na\n\n## Notas\n\nb\n',
		'Outra.md': '# Outra\n\nVer [[Plano]] e [[Nada]].\n',
		'Casa/Cor.md': 'x',
		'Casa/Leis.md': 'x',
		'Fechada/Regra.md': 'x',
		'Privada/Cofre.md': 'x',
		'Skills/tom.md': 'Escreve de forma formal.',
		'Playbook.md': 'x'
	};
	for (const [path, content] of Object.entries(notes)) {
		await service.writeNote(site, `${root}/${path}`, content);
	}
	await service.setNoteProtected(ownerId, `${root}/Casa/Leis.md`, true);
	await service.setFolderFlags(ownerId, `${root}/Fechada`, { isProtected: true });
	await service.setFolderFlags(ownerId, `${root}/Privada`, { isPrivate: true });
}

interface Place {
	/** Whose notebook the mounted folder is in, and who sees it as `MOUNT`. */
	ownerId: string;
	caller: Scope;
}

async function aShare(access: 'read' | 'write'): Promise<Place> {
	const ownerId = await createUser('Ana');
	const callerId = await createUser('Rui');
	await fill(ownerId, ROOT);
	const [folderId] = await service.folderIdsByPath(ownerId, [ROOT]);
	const { share: made } = await shareAccepted({
		ownerId,
		folderId,
		email: await emailOf(callerId),
		access
	});
	await db
		.update(share)
		.set({ mountName: MOUNT.slice(1) })
		.where(eq(share.id, made.id));
	const [skills] = await sharedSkills(siteScope(callerId));
	await acceptShareSkills(callerId, made.id, skills.fingerprint);
	return { ownerId, caller: agent(callerId) };
}

async function aTeamSpace(): Promise<Place> {
	const adminId = await createUser('Ana');
	const callerId = await createUser('Rui');
	await createTeam({ creatorId: adminId, name: 'Oficina', trial: true });
	const { invitation } = await inviteMember(adminId, await emailOf(callerId));
	await acceptInvitation(callerId, invitation.id);
	await db
		.update(teamMember)
		.set({ mountName: MOUNT.slice(1) })
		.where(eq(teamMember.userId, callerId));
	const [space] = await db
		.select({ ownerId: team.ownerUserId, folderId: team.folderId })
		.from(team)
		.innerJoin(teamMember, eq(teamMember.teamId, team.id))
		.where(eq(teamMember.userId, callerId));
	// A place with names of its own, in place of the one every team space has.
	await db.update(folder).set({ path: ROOT }).where(eq(folder.id, space.folderId));
	await fill(space.ownerId, ROOT);
	return { ownerId: space.ownerId, caller: agent(callerId) };
}

/** Every refusal of a tool that names a path, for the notes of `fill` under `at`. */
function refusals(at: string): [Tool, object, string][] {
	const missing = `not_found: Note not found: "${at}/Nada.md"`;
	const content = 'x';
	const hidden = `${at}/a${String.fromCodePoint(0x200b)}b`;
	return [
		['read_note', { path: `${at}/Nada` }, missing],
		[
			'read_note',
			{ path: ` ${at}/ Casa \\Nada.MD/ ` },
			`not_found: Note not found: "${at}/Casa/Nada.md"`
		],
		[
			'read_note',
			{ path: `${at}/Café`.normalize('NFD') },
			`not_found: Note not found: "${at}/Café.md"`
		],
		['read_note', { path: `${at}/a "b" c` }, `not_found: Note not found: "${at}/a "b" c.md"`],
		[
			'read_note',
			{ path: `${at}/Privada/Cofre` },
			`not_found: Note not found: "${at}/Privada/Cofre.md"`
		],
		['read_note', { path: `${at}/../x` }, `invalid_path: Invalid path: "${at}/../x"`],
		['read_note', { path: `${at}/a#b` }, `invalid_path: Invalid path: "${at}/a#b"`],
		['get_note_metadata', { path: `${at}/Nada` }, missing],
		['get_note_metadata', { path: `${at}/a//b` }, `invalid_path: Invalid path: "${at}/a//b"`],
		['list_notes', { folder: `${at}/./x` }, `invalid_path: Invalid path: "${at}/./x"`],
		['write_note', { path: `${at}/Nada`, content, expected_version: 2 }, missing],
		[
			'write_note',
			{ path: `${at}/Privada/x`, content },
			`not_found: Note not found: "${at}/Privada/x.md"`
		],
		[
			'write_note',
			{ path: `${at}/Plano`, content, expected_version: 0 },
			`conflict: "${at}/Plano.md" changed since version 0 (now version 1). Read it again before editing.`
		],
		[
			'write_note',
			{ path: `${at}/.x`, content },
			`invalid_path: Invalid path: "${at}/.x.md". A name cannot start with a dot.`
		],
		[
			'write_note',
			{ path: hidden, content },
			`invalid_path: Invalid path: "${hidden}.md". A name cannot hold control or invisible characters.`
		],
		['edit_note', { path: `${at}/Nada`, content }, missing],
		[
			'edit_note',
			{ path: `${at}/Plano`, content, expected_version: 9 },
			`conflict: "${at}/Plano.md" changed since version 9 (now version 1). Read it again before editing.`
		],
		[
			'edit_note',
			{ path: `${at}/Casa/Leis`, content },
			`read_only: "${at}/Casa/Leis.md" is protected: agents can read it but not change it`
		],
		[
			'write_note',
			{ path: `${at}/Fechada/Nova`, content },
			`read_only: "${at}/Fechada/Nova.md" is in a protected folder: agents can read it but not change it`
		],
		['delete_note', { path: `${at}/Nada` }, missing],
		['move_note', { from: `${at}/Nada`, to: `${at}/B` }, missing],
		[
			'move_note',
			{ from: `${at}/Plano`, to: `${at}/Outra` },
			`exists: A note already exists at "${at}/Outra.md"`
		],
		[
			'move_note',
			{ from: `${at}/Plano`, to: `${at}/Privada/Plano` },
			`not_found: Note not found: "${at}/Privada/Plano.md"`
		],
		[
			'move_note',
			{ from: `${at}/Plano`, to: `${at}/b/../c` },
			`invalid_path: Invalid path: "${at}/b/../c"`
		],
		[
			'move_note',
			{ from: `${at}/Plano`, to: `${at}/Fechada/Plano` },
			`read_only: "${at}/Fechada/Plano.md" is in a protected folder: agents can read it but not change it`
		],
		...['Nada', 'Privada'].map((name): [Tool, object, string] => [
			'move_folder',
			{ folder: `${at}/${name}`, into: '' },
			`not_found: Folder not found: "${at}/${name}"`
		]),
		['move_folder', { folder: `${at}/../x`, into: '' }, `invalid_path: Invalid path: "${at}/../x"`],
		['delete_folder', { path: `${at}/Nada` }, `not_found: Folder not found: "${at}/Nada"`],
		['delete_folder', { path: `${at}/../x` }, `invalid_path: Invalid folder path: "${at}/../x"`],
		['delete_folder', { path: `${at}/Casa` }, `read_only: ${FOLDER_KEPT}`]
	];
}

/** What the calls of `refusals` answer, in the same form. */
async function answers(call: Call, at: string): Promise<[Tool, object, string][]> {
	const got: [Tool, object, string][] = [];
	for (const [tool, args] of refusals(at)) {
		const r = await call(tool, args);
		got.push([tool, args, r.isError ? r.text : 'no error']);
	}
	return got;
}

/**
 * Calls of every tool for the notes of `fill` under `at`, which ends in the name of `MOUNT`. The
 * person has a folder `Minha`. A new tool must join this list, so its answers are checked too.
 */
function everyCall(at: string): Record<Tool, object[]> {
	const paths = [
		'',
		'/',
		'/Nada',
		'/../x',
		'/a//b',
		'/a|b',
		'/.x',
		`/a${String.fromCodePoint(0x202e)}b`,
		`/${'y'.repeat(600)}`,
		'/ Casa \\Leis',
		'/Casa',
		'/Casa/Cor',
		'/Fechada',
		'/Fechada/Regra',
		'/Privada',
		'/Privada/Cofre',
		'/Skills',
		'/Skills/tom',
		'/Playbook',
		'/Outra',
		'/Plano'
	].map((p) => `${at}${p}`);
	const each = (args: (path: string) => object[]) => paths.flatMap(args);
	const content = 'x';
	return {
		start_session: [
			{ topic: 'Obra' },
			{ topic: 'Casa' },
			{ topic: 'carvalho' },
			{ topic: '@' },
			{ topic: at }
		],
		list_skills: [{}],
		get_skill: [{ name: 'tom' }, { name: 'nada' }, ...each((name) => [{ name }])],
		list_folders: [{}],
		list_tags: [{}],
		search_notes: [{ query: 'carvalho' }, { query: 'Plano' }, { query: ' ' }, { query: '"' }],
		list_notes: [{}, { name: 'a' }, ...each((path) => [{ folder: path }])],
		read_note: each((path) => [
			{ path },
			{ path, outline: true },
			{ path, section: 'Notas' },
			{ path, section: 'Nada' }
		]),
		get_note_metadata: each((path) => [{ path }]),
		write_note: each((path) => [
			{ path, content, expected_version: 7 },
			{ path: `${path}/Nova`, content }
		]),
		edit_note: each((path) => [
			{ path, content, expected_version: 7 },
			{ path, content, section: 'Notas' },
			{ path, content, operation: 'replace', old_text: 'nada' },
			{ path, content }
		]),
		move_note: [
			...each((path) => [
				{ from: path, to: path },
				{ from: path, to: `${at}/Outra` },
				{ from: path, to: 'Fora' },
				{ from: `${at}/Plano`, to: path }
			]),
			{ from: `${at}/Plano`, to: `${at}/Casa/Plano` }
		],
		delete_note: each((path) => [{ path }]),
		move_folder: [
			...each((path) => [
				{ folder: path, into: 'Nada' },
				{ folder: at, into: path }
			]),
			{ folder: at, into: 'Minha' },
			{ folder: MOUNT, into: 'Minha' },
			{ folder: `Minha/${MOUNT.slice(1)}`, into: '' }
		],
		delete_folder: each((path) => [{ path }, { path, recursive: true }])
	};
}

/** The text of the error a call of the site ends with. */
function text(change: Promise<unknown>): Promise<string> {
	return change.then(
		() => 'done',
		(err: unknown) => (err as Error).message
	);
}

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

/** The answer of a call that waits for the open transaction, committed once it waits. */
async function racing<T>(commit: () => Promise<void>, call: Promise<T>): Promise<T> {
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
	await commit();
	return call;
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe.each([
	['a shared folder', () => aShare('write')],
	['a team space', aTeamSpace]
])('the connector names paths of %s as the caller sees them', (name, make) => {
	let ownerId: string;
	let caller: Scope;

	beforeEach(async () => {
		({ ownerId, caller } = await make());
	});

	it('in every refusal that names a path', async () => {
		await withClient(caller, async (call) => {
			expect(await answers(call, MOUNT)).toEqual(refusals(MOUNT));
		});
	});

	it('for the mount itself, and for another spelling of its name', async () => {
		await withClient(caller, async (call) => {
			const root = `not_found: Note not found: "${MOUNT}"`;
			expect((await call('read_note', { path: MOUNT })).text).toBe(root);
			expect((await call('write_note', { path: `${MOUNT}/`, content: 'x' })).text).toBe(root);
			expect((await call('delete_note', { path: MOUNT })).text).toBe(root);
			expect((await call('move_note', { from: `${MOUNT}/Plano`, to: MOUNT })).text).toBe(root);
			expect((await call('read_note', { path: `${MOUNT.toUpperCase()}/Nada` })).text).toBe(
				`not_found: Note not found: "${MOUNT}/Nada.md"`
			);
		});
	});

	it('when another change comes first', async () => {
		await withClient(caller, async (call) => {
			const insert = (path: string) =>
				open(async (tx) => {
					await tx.insert(note).values({ ownerId, path: `${ROOT}/${path}`, content: 'x' });
				});
			const created = await racing(
				await insert('Nova.md'),
				call('write_note', { path: `${MOUNT}/Nova`, content: 'y' })
			);
			expect(created.text).toBe(
				`conflict: "${MOUNT}/Nova.md" was created at the same time. Try again.`
			);
			const moved = await racing(
				await insert('Destino.md'),
				call('move_note', { from: `${MOUNT}/Plano`, to: `${MOUNT}/Destino` })
			);
			expect(moved.text).toBe(`exists: A note already exists at "${MOUNT}/Destino.md"`);
			// The owner moves the note away, with the folder above it, while the delete waits.
			const renamed = await racing(
				await open((tx) =>
					tx
						.update(note)
						.set({ path: 'Quimera/Nova/Plano.md' })
						.where(and(eq(note.ownerId, ownerId), eq(note.path, `${ROOT}/Plano.md`)))
				),
				call('delete_note', { path: `${MOUNT}/Plano` })
			);
			expect(renamed.text).toBe(`not_found: Note not found: "${MOUNT}/Plano.md"`);
		});
	});

	it('when the headings of a note cannot be read, or it keeps changing', async () => {
		const pool = workerPool();
		const real = pool.run.bind(pool);
		const edit = { path: `${MOUNT}/Plano`, section: 'Plano', content: 'x' };
		await withClient(caller, async (call) => {
			const run = vi.spyOn(pool, 'run').mockRejectedValue(new RenderBusy());
			for (const [tool, args] of [
				['read_note', { path: `${MOUNT}/Plano`, outline: true }],
				['read_note', { path: `${MOUNT}/Plano`, section: 'Plano' }],
				['edit_note', edit]
			] as const) {
				const r = await call(tool, args);
				expect(r.text).toContain(
					`invalid_request: The headings of "${MOUNT}/Plano.md" could not be read now: `
				);
				expect(r.all).not.toMatch(OWNER_WORDS);
			}
			run.mockImplementation(async (...args: Parameters<typeof real>) => {
				await db
					.update(note)
					.set({ version: sql`${note.version} + 1` })
					.where(and(eq(note.ownerId, ownerId), eq(note.path, `${ROOT}/Plano.md`)));
				return real(...args);
			});
			expect((await call('edit_note', edit)).text).toBe(
				`conflict: "${MOUNT}/Plano.md" kept changing during the edit. Try again.`
			);
		});
	});

	it('in every answer of every tool, the instructions and the skills', async () => {
		const calls = everyCall(MOUNT);
		expect(Object.keys(calls).sort()).toEqual([...READ_TOOLS, ...WRITE_TOOLS].sort());

		await workspace.createFolder(siteScope(caller.userId), 'Minha');
		await withClient(caller, async (call, client) => {
			expect(client.getInstructions()).toContain(`"${MOUNT}"`);
			expect(client.getInstructions()).not.toMatch(OWNER_WORDS);
			const { skills } = await client.request(
				{ method: 'skills/list', params: {} },
				z.object({ skills: z.array(z.looseObject({ uri: z.string() })) })
			);
			expect(JSON.stringify(skills)).not.toMatch(OWNER_WORDS);
			expect(skills.filter((s) => s.uri.includes('/obra/tom/'))).toHaveLength(1);
			for (const { uri } of skills) {
				const read = await client.readResource({ uri });
				expect(JSON.stringify(read)).not.toMatch(OWNER_WORDS);
			}

			const wrong: string[] = [];
			const answered = new Set<Tool>();
			for (const tool of [...READ_TOOLS, ...WRITE_TOOLS]) {
				for (const args of calls[tool]) {
					const r = await call(tool, args);
					if (OWNER_WORDS.test(r.all)) wrong.push(`${tool} ${JSON.stringify(args)}: ${r.text}`);
					if (!r.isError) answered.add(tool);
				}
			}
			expect(wrong).toEqual([]);
			// Each tool also answered without an error, so its replies are checked too. The team space
			// is the one that `move_folder` never moves.
			const moves = name === 'a shared folder';
			expect([...answered].sort()).toEqual(
				Object.keys(calls)
					.filter((tool) => moves || tool !== 'move_folder')
					.sort()
			);
		});
	}, 60_000);

	it('in the refusals no tool reaches', async () => {
		const [mount] = await mountsForScope(caller);
		const stale = actInMount(caller, mount, (inside) =>
			service.writeNote(inside, `${ROOT}/Plano.md`, 'x', { expectedId: randomUUID() })
		);
		expect(await text(stale)).toBe(
			`"${MOUNT}/Plano.md" is another note now. Read it again before editing.`
		);
		await workspace.createFolder(caller, `${MOUNT}/Vazia`);
		const taken = await racing(
			await open((tx) => tx.insert(folder).values({ ownerId, path: `${ROOT}/Destino` })),
			text(
				actInMount(caller, mount, (inside) =>
					service.renameFolder(inside, `${ROOT}/Vazia`, `${ROOT}/Destino`)
				)
			)
		);
		expect(taken).toBe(`A folder or note already exists at "${MOUNT}/Destino"`);
	});

	it('in the refusals of folder changes, which only the site makes', async () => {
		const { createFolder, renameFolder } = workspace;
		expect(await text(createFolder(caller, `${MOUNT}/Casa`))).toBe(
			`A folder already exists at "${MOUNT}/Casa"`
		);
		expect(await text(createFolder(caller, `${MOUNT}/Privada/x`))).toBe(
			`Folder not found: "${MOUNT}/Privada/x"`
		);
		expect(await text(renameFolder(caller, `${MOUNT}/Nada`, `${MOUNT}/B`))).toBe(
			`Folder not found: "${MOUNT}/Nada"`
		);
		await createFolder(caller, `${MOUNT}/Vazia`);
		expect(await text(renameFolder(caller, `${MOUNT}/Vazia`, `${MOUNT}/Casa`))).toBe(
			`A folder already exists at "${MOUNT}/Casa"`
		);
	});
});

describe('the connector in a shared folder that is in one of the person’s own folders', () => {
	/** The place of the share. No answer may give it as a path, and `list_folders` names the folder. */
	const PLACE = 'Arca/Baú';
	const PLACED = `${PLACE}/${MOUNT.slice(1)}`;
	const PLACED_PATH = /Baú\/+Obra/i;
	let ownerId: string;
	let caller: Scope;
	let site: Scope;

	beforeEach(async () => {
		({ ownerId, caller } = await aShare('write'));
		site = siteScope(caller.userId);
		await workspace.createFolder(site, PLACE);
		await workspace.createFolder(site, 'Minha');
		await workspace.placeSharedFolder(site, MOUNT, PLACE);
	});

	it.each([MOUNT, PLACED])(
		'gives no path of the place, for the path %s',
		async (at) => {
			await workspace.writeNote(site, 'Minha/Índice.md', `[[${PLACED}/Plano]] [[${MOUNT}/Outra]]`);
			await withClient(caller, async (call, client) => {
				expect(client.getInstructions()).toContain(`"${MOUNT}" (read and write)`);
				expect(client.getInstructions()).not.toMatch(PLACED_PATH);
				const { skills } = await client.request(
					{ method: 'skills/list', params: {} },
					z.object({ skills: z.array(z.looseObject({ uri: z.string() })) })
				);
				expect(JSON.stringify(skills)).not.toMatch(PLACED_PATH);
				for (const { uri } of skills) {
					expect(JSON.stringify(await client.readResource({ uri }))).not.toMatch(PLACED_PATH);
				}
				const links = await call('get_note_metadata', { path: 'Minha/Índice' });
				expect(links.all).toContain(`${MOUNT}/Plano.md`);
				expect(links.all).toContain(`${MOUNT}/Outra.md`);
				expect(links.all).not.toMatch(PLACED_PATH);

				const calls = everyCall(at);
				const wrong: string[] = [];
				const answered = new Set<Tool>();
				for (const tool of [...READ_TOOLS, ...WRITE_TOOLS]) {
					// The calls of `move_folder` end at the top of the notebook.
					if (tool === 'delete_folder') await workspace.placeSharedFolder(site, MOUNT, PLACE);
					for (const args of calls[tool]) {
						const r = await call(tool, args);
						if (PLACED_PATH.test(r.all)) wrong.push(`${tool} ${JSON.stringify(args)}: ${r.text}`);
						if (OWNER_WORDS.test(r.all)) wrong.push(`${tool} ${JSON.stringify(args)}: ${r.text}`);
						if (!r.isError) answered.add(tool);
					}
				}
				expect(wrong).toEqual([]);
				expect([...answered].sort()).toEqual(Object.keys(calls).sort());
			});
		},
		60_000
	);

	it('answers the two paths with the same words', async () => {
		await withClient(caller, async (call) => {
			const named = refusals(MOUNT).map(([, , said]) => said);
			expect((await answers(call, PLACED)).map(([, , said]) => said)).toEqual(named);
		});
	});

	it('says where the folder is as data, beside its path', async () => {
		await withClient(caller, async (call) => {
			const listed = await call('list_folders', {});
			expect(listed.text).toMatch(
				/^<<<begin folder list (\w+)>>>\n[^]*\n<<<end folder list \1>>>$/
			);
			expect(listed.text).toContain(`\n- ${MOUNT}/ (3) [in ${PLACE}/]\n- ${MOUNT}/Casa/ (2)\n`);
			const { structuredContent } = JSON.parse(listed.all) as {
				structuredContent: { folders: workspace.WorkspaceFolder[] };
			};
			const root = structuredContent.folders.find((f) => f.path === MOUNT);
			expect(root?.shared).toMatchObject({ root: MOUNT, place: PLACE });
			const session = await call('start_session', { topic: 'Arca' });
			expect(session.text).toContain(`- ${MOUNT}/\n`);
			expect((await call('list_notes', { folder: 'Arca' })).text).toContain(`${MOUNT}/Plano.md`);
		});
	});

	it('returns a shared folder by its path when the folder around it is deleted', async () => {
		await withClient(caller, async (call) => {
			const r = await call('delete_folder', { path: 'Arca', recursive: true });
			expect(r.isError).toBe(false);
			expect(r.text).toContain(`\n- ${MOUNT}\n`);
			expect(r.all).not.toMatch(PLACED_PATH);
		});
	});

	/** The paths that the lists gave the assistant, as it uses them later. */
	const known = async (call: Call, name: string) => {
		const { text } = await call('list_notes', {});
		const path = text.match(new RegExp(`- \\S+ (.*/${name}\\.md)`))?.[1];
		expect(path).toBeDefined();
		return path!;
	};
	const ownPaths = async () =>
		(await db.select({ path: note.path }).from(note).where(eq(note.ownerId, caller.userId))).map(
			(n) => n.path
		);

	it('makes no own note for a path it gave, after the folder moved', async () => {
		await withClient(caller, async (call) => {
			const path = await known(call, 'Plano');
			await workspace.placeSharedFolder(site, MOUNT, 'Minha');
			const r = await call('write_note', { path, content: 'dois' });
			expect(r.text).toBe(`Updated ${MOUNT}/Plano.md (version 2)`);
			const { content } = await service.readNote(siteScope(ownerId), `${ROOT}/Plano.md`);
			expect(content).toBe('dois');
			expect(await ownPaths()).toEqual([]);
		});
	});

	it.each(['every folder', 'the folder around it'])(
		'makes no own note for a path it gave to a connection with %s, after the share ended',
		async (sees) => {
			const scope = sees === 'every folder' ? caller : { ...caller, folderPaths: ['Arca'] };
			await withClient(scope, async (call) => {
				const path = await known(call, 'Plano');
				const [made] = await db.select().from(share).where(eq(share.granteeId, caller.userId));
				await revokeShare(ownerId, made.id);
				for (const tool of ['write_note', 'edit_note']) {
					const r = await call(tool, { path, content: 'dois' });
					expect(r.text, tool).toBe(`not_found: No shared folder "${MOUNT}"`);
				}
				expect(await ownPaths()).toEqual([]);
			});
		}
	);

	it('gives a path that opens as a link in a note of the share', async () => {
		await withClient(caller, async (call) => {
			const target = (await known(call, 'Outra')).replace(/\.md$/, '');
			await call('write_note', { path: `${MOUNT}/Casa/Nova`, content: `[[${target}]]` });
		});
		for (const place of [PLACE, 'Minha', null]) {
			await workspace.placeSharedFolder(site, MOUNT, place).catch(() => undefined);
			const root = (await workspace.listFolders(site)).find((f) => f.shared)!.path;
			const { links } = await workspace.getNoteMetadata(site, `${root}/Casa/Nova.md`);
			expect(links.resolved, root).toHaveLength(1);
			expect(links.unresolved, root).toEqual([]);
		}
	});
});

describe('the connector in a shared folder with read access', () => {
	it('names paths as the caller sees them', async () => {
		const { caller } = await aShare('read');
		await withClient(caller, async (call) => {
			const missing = `not_found: Note not found: "${MOUNT}/Nada.md"`;
			for (const [tool, args] of [
				['read_note', { path: `${MOUNT}/Nada` }],
				['get_note_metadata', { path: `${MOUNT}/Nada` }],
				['edit_note', { path: `${MOUNT}/Nada`, content: 'x' }],
				['delete_note', { path: `${MOUNT}/Nada` }],
				['move_note', { from: `${MOUNT}/Nada`, to: `${MOUNT}/B` }]
			] as const) {
				expect((await call(tool, args)).text, tool).toBe(missing);
			}
			const write = await call('write_note', { path: `${MOUNT}/Plano`, content: 'x' });
			expect(write.text).toBe('read_only: This connection can only read notes');
		});
	});
});

describe('the connector in the own notebook', () => {
	it('names paths as they are stored', async () => {
		const ownerId = await createUser('Ana');
		await fill(ownerId, ROOT);
		await withClient(agent(ownerId), async (call) => {
			expect(await answers(call, ROOT)).toEqual(refusals(ROOT));
			expect((await call('read_note', { path: 'Nada' })).text).toBe(
				'not_found: Note not found: "Nada.md"'
			);
		});
	});
});

describe('the skills extension', () => {
	it('names a skill it cuts, and one it leaves out, by its place in the extension', async () => {
		const { ownerId, caller } = await aShare('write');
		await service.writeNote(siteScope(ownerId), `${ROOT}/Skills/longa.md`, 'x');
		await service.writeNote(
			siteScope(ownerId),
			`${ROOT}/Casa/Skills/longa.md`,
			`---\ndescription: ${'x'.repeat(1025)}\n---\nTexto.`
		);
		// No description and no paragraph to take one from: the extension cannot serve it.
		await service.writeNote(siteScope(ownerId), `${ROOT}/Casa/Skills/vazia.md`, '# Vazia');
		const [shared] = await sharedSkills(caller);
		await acceptShareSkills(caller.userId, shared.mount.shareId, shared.fingerprint);
		const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		await withClient(caller, async (_, client) => {
			const cut = await client.readResource({ uri: 'skill://shared/obra-casa/longa/SKILL.md' });
			expect(JSON.stringify(cut)).toContain(`${'x'.repeat(1023)}…`);
			expect(JSON.stringify(cut)).not.toContain('x'.repeat(1024));
			expect(JSON.stringify(cut)).not.toMatch(OWNER_WORDS);
			const uri = 'skill://shared/obra-casa/vazia/SKILL.md';
			const refused = await text(client.readResource({ uri }));
			expect(refused).toContain(uri);
			expect(refused).not.toMatch(OWNER_WORDS);
			expect(warn).toHaveBeenCalledTimes(1);
			expect(JSON.stringify(warn.mock.calls)).not.toMatch(OWNER_WORDS);
			expect(error).not.toHaveBeenCalled();
		});
	});

	it('answers an unexpected error as the tools do, with the details in the log', async () => {
		const { caller } = await aShare('write');
		const log = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
		await withClient(caller, async (_, client) => {
			const failed = new Error('unexpected');
			vi.spyOn(service, 'notesWithContent').mockRejectedValue(failed);
			await expect(client.readResource({ uri: 'skill://base/x/SKILL.md' })).rejects.toThrow(
				/internal_error: the server could not complete this call$/
			);
			expect(log).toHaveBeenCalledWith({ err: failed }, 'skills extension failed');
		});
	});
});
