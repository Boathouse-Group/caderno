import { and, eq, inArray, isNull, like, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hold, start, until, waiting } from '../../../../tests/helpers/locks';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import {
	deletedAccount,
	folder,
	note,
	noteVersion,
	share,
	shareDecline,
	team,
	teamMember,
	user,
	userSuspension
} from '#lib/server/db/schema.ts';
import {
	createApiToken,
	editConnection,
	revokeConnection,
	scopeForApiToken
} from '#lib/server/connections.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import * as lock from '#lib/server/sharing/lock.ts';
import { followRenames } from '#lib/server/sharing/owner-rename.ts';
import { createShare, revokeShare } from '#lib/server/sharing/sharing.ts';
import {
	createTeam,
	removeMember,
	exportTeamEvents,
	recentTeamEvents,
	restoreTeamTrash,
	revokeMemberConnections,
	teamFor
} from '#lib/server/teams/teams.ts';
import {
	deleteAccount,
	deletedAccountHash,
	redeleteFromHashes
} from '../../../../scripts/account-deletion.ts';
import { siteScope, type Scope } from './scope';
import { setFolderFlagsById } from './service';
import { TURN_BUSY_MESSAGE } from './turns';
import * as ws from './workspace';

/*
 * A folder operation (delete, rename) beside an operation that puts a live note or a new folder
 * in that folder. The second operation runs in a second copy of the app's modules, as another
 * process does: its own database connections and its own note turns (`turns.ts`). Each test
 * stops the first operation on a row that the test holds, starts the second one, and then lets
 * the first one go on.
 */

/** The app's modules as a second process loads them. */
async function secondProcess() {
	vi.resetModules();
	const { db } = await import('#lib/server/db/index.ts');
	return {
		db,
		ws: await import('./workspace'),
		lock: await import('#lib/server/sharing/lock.ts'),
		service: await import('./service'),
		history: await import('./history'),
		turns: await import('./turns'),
		teams: await import('#lib/server/teams/teams.ts'),
		sharing: await import('#lib/server/sharing/sharing.ts'),
		ownerRename: await import('#lib/server/sharing/owner-rename.ts'),
		config: await import('#lib/server/plans/config.ts')
	};
}
type Process = Awaited<ReturnType<typeof secondProcess>>;

const plan = {
	notes: null,
	notesPerAcceptedInvite: 0,
	notesMax: null,
	assistants: null,
	historyDays: null,
	sharedFolders: null,
	warnAtNotes: [],
	checkout: true
};
const config: PlansConfig = {
	defaultPlan: 'free',
	plans: { free: plan },
	teams: {
		memberPlan: 'free',
		minSeats: 3,
		maxSeats: 8,
		trial: { days: 21, seats: 4 },
		checkout: true
	}
};

let other: Process;
beforeAll(async () => {
	other = await secondProcess();
	other.config.setPlansConfigForTests(config);
});
afterAll(() => other.db.$client.end());
beforeEach(() => setPlansConfigForTests(config));
afterEach(() => setPlansConfigForTests(undefined));

/** A notebook, its person, and how both the owner and the person write the paths in it. */
interface Place {
	ownerId: string;
	personId: string;
	/** What the owner's paths start with. */
	base: string;
	/** What the person's paths start with. */
	seen: string;
}

async function ownPlace(): Promise<Place> {
	const id = await createUser('Ana');
	return { ownerId: id, personId: id, base: '', seen: '' };
}

async function teamPlace(): Promise<Place> {
	const admin = await createUser('Ana');
	const name = `Equipa ${Math.random().toString(36).slice(2, 7)}`;
	await createTeam({ creatorId: admin, name, trial: true });
	const [row] = await db
		.select({ ownerId: team.ownerUserId, path: folder.path })
		.from(teamMember)
		.innerJoin(team, eq(team.id, teamMember.teamId))
		.innerJoin(folder, eq(folder.id, team.folderId))
		.where(eq(teamMember.userId, admin));
	return {
		ownerId: row.ownerId,
		personId: admin,
		base: `${row.path}/`,
		seen: `@${(await teamFor(admin))!.mount}/`
	};
}

/** The owner's live notes, as paths below the place. */
async function liveNotes(p: Place): Promise<string[]> {
	const rows = await db
		.select({ path: note.path })
		.from(note)
		.where(and(eq(note.ownerId, p.ownerId), isNull(note.deletedAt)));
	return rows.map((r) => r.path.slice(p.base.length)).sort();
}

async function folderPaths(ownerId: string): Promise<string[]> {
	const rows = await db
		.select({ path: folder.path })
		.from(folder)
		.where(eq(folder.ownerId, ownerId));
	return rows.map((r) => r.path).sort();
}

/** The live notes and the folders of an owner that have no row for a folder above them. */
async function withoutFolder(p: Place): Promise<string[]> {
	const folders = await folderPaths(p.ownerId);
	const notes = (await liveNotes(p)).map((path) => `${p.base}${path}`);
	const above = (path: string) =>
		path
			.split('/')
			.slice(0, -1)
			.map((_, i, parts) => parts.slice(0, i + 1).join('/'));
	return [...notes, ...folders].filter((path) => above(path).some((f) => !folders.includes(f)));
}

async function folderId(ownerId: string, path: string): Promise<string> {
	const [row] = await db
		.select({ id: folder.id })
		.from(folder)
		.where(and(eq(folder.ownerId, ownerId), eq(folder.path, path)));
	return row.id;
}

async function emailOf(userId: string): Promise<string> {
	const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
	return row.email;
}

/** An API token of the person that writes in the folders, and the scope of a request with it. */
async function tokenFor(userId: string, folderIds: string[]) {
	const made = await createApiToken({ userId, name: 'Script', access: 'write', folderIds });
	return { id: made.connection.id, scope: (await scopeForApiToken(made.token))! };
}

/** Holds the person's row: a new note, a new folder and a new version refer to it. */
const holdPerson = (p: Place) =>
	hold((tx) => tx.select().from(user).where(eq(user.id, p.personId)).for('update'));

/** Holds a live note's row. */
const holdNote = (p: Place, path: string) =>
	hold((tx) =>
		tx
			.select()
			.from(note)
			.where(
				and(eq(note.ownerId, p.ownerId), eq(note.path, `${p.base}${path}`), isNull(note.deletedAt))
			)
			.for('update')
	);

/** Holds a folder's row: a delete or a rename locks it before any note. */
const holdFolder = (p: Place, path: string) =>
	hold((tx) =>
		tx
			.select()
			.from(folder)
			.where(and(eq(folder.ownerId, p.ownerId), eq(folder.path, `${p.base}${path}`)))
			.for('update')
	);

/** Holds the lock on the owner's folders, in the first process. */
const holdFolders = (ownerId: string, mode: 'shared' | 'exclusive') =>
	hold(
		() => Promise.resolve(),
		(change) => lock.inOwnerFolders(ownerId, mode, change)
	);

/** How an operation ended: `ok`, or the code of its error (`40P01` is a deadlock). */
function ending(result: { ok: boolean; error?: unknown }): unknown {
	if (result.ok) return 'ok';
	const error = result.error as { code?: string; cause?: { code?: string } };
	return error.cause?.code ?? error.code ?? error;
}

/** Runs `first` until it waits for the row `held` holds, then `second`, then lets both end. */
async function inOrder<A, B>(
	held: () => Promise<() => Promise<void>>,
	first: () => Promise<A>,
	second: () => Promise<B>
) {
	const release = await held();
	const a = start(first());
	try {
		await until(async () => (await waiting()) === 1);
		const b = start(second());
		// The second one waits in the database for an exclusive lock, and outside it for a shared one.
		await until(async () => b.done || (await waiting()) === 2 || other.lock.folderWaits() === 1);
		await release();
		return [await a.result, await b.result] as const;
	} finally {
		await release();
	}
}

/** The id of a note of the place in the recycle bin, put there by the person. */
async function deletedNote(p: Place, path: string): Promise<string> {
	const scope = siteScope(p.personId);
	await ws.writeNote(scope, `${p.seen}${path}`, 'x');
	await ws.deleteNote(scope, `${p.seen}${path}`);
	const [row] = await db
		.select({ id: note.id })
		.from(note)
		.where(and(eq(note.ownerId, p.ownerId), eq(note.path, `${p.base}${path}`)));
	return row.id;
}

const folderOps = {
	delete: (p: Place) => ws.deleteFolder(siteScope(p.personId), `${p.seen}Obra`),
	rename: (p: Place) => ws.renameFolder(siteScope(p.personId), `${p.seen}Obra`, `${p.seen}Casa`)
};

/** The operations that put something in `Obra`, each ready to run in the second process. */
const puts: {
	name: string;
	place: () => Promise<Place>;
	prepare: (p: Place) => Promise<() => Promise<unknown>>;
	/** A restore follows the recycle bin, which a rename takes with the folder. */
	followsRename?: boolean;
	puts: 'note' | 'folder';
}[] = [
	{
		name: 'a new note',
		place: ownPlace,
		puts: 'note',
		prepare: (p) =>
			Promise.resolve(() => other.ws.writeNote(siteScope(p.personId), 'Obra/Nova.md', 'x'))
	},
	{
		name: 'a note move',
		place: ownPlace,
		puts: 'note',
		prepare: async (p) => {
			await ws.writeNote(siteScope(p.personId), 'Solta.md', 'x');
			return () => other.ws.moveNote(siteScope(p.personId), 'Solta.md', 'Obra/Nova.md');
		}
	},
	{
		name: 'a restore',
		place: ownPlace,
		puts: 'note',
		followsRename: true,
		prepare: async (p) => {
			const id = await deletedNote(p, 'Obra/Nova.md');
			return () => other.history.restoreFromTrash(p.personId, id);
		}
	},
	{
		name: 'a team restore',
		place: teamPlace,
		puts: 'note',
		followsRename: true,
		prepare: async (p) => {
			const id = await deletedNote(p, 'Obra/Nova.md');
			return () => other.teams.restoreTeamTrash(p.personId, id);
		}
	},
	{
		name: 'the starter notes',
		place: ownPlace,
		puts: 'note',
		prepare: (p) =>
			Promise.resolve(() =>
				other.service.createTemplateNotes(p.personId, [{ path: 'Obra/Nova.md', content: 'x' }])
			)
	},
	{
		name: 'a new sub-folder',
		place: ownPlace,
		puts: 'folder',
		prepare: (p) => Promise.resolve(() => other.ws.createFolder(siteScope(p.personId), 'Obra/Nova'))
	}
];

describe.each(puts)('$name beside a folder operation, in two processes', (put) => {
	let p: Place;
	let run: () => Promise<unknown>;
	beforeEach(async () => {
		p = await put.place();
		await ws.writeNote(siteScope(p.personId), `${p.seen}Obra/Plano.md`, 'x');
		run = await put.prepare(p);
	});

	const isNote = put.puts === 'note';

	/** Both ended well, and everything has its folder rows. */
	async function expectWhole(results: readonly { ok: boolean }[], notes: string[]) {
		expect(results.map(ending)).toEqual(['ok', 'ok']);
		expect(await withoutFolder(p)).toEqual([]);
		expect(await liveNotes(p)).toEqual(notes);
	}

	it('before the delete: the folder goes with what came in', async () => {
		await expectWhole(
			await inOrder(
				() => holdPerson(p),
				run,
				() => folderOps.delete(p)
			),
			[]
		);
		expect(await folderPaths(p.ownerId)).toEqual(p.base ? [p.base.slice(0, -1)] : []);
	});

	it('after the delete: the folder comes back with what came in', async () => {
		await expectWhole(
			await inOrder(
				() => holdNote(p, 'Obra/Plano.md'),
				() => folderOps.delete(p),
				run
			),
			isNote ? ['Obra/Nova.md'] : []
		);
		expect(await folderPaths(p.ownerId)).toContain(isNote ? `${p.base}Obra` : 'Obra/Nova');
	});

	it('before the rename: what came in moves with the folder', async () => {
		await expectWhole(
			await inOrder(
				() => holdPerson(p),
				run,
				() => folderOps.rename(p)
			),
			isNote ? ['Casa/Nova.md', 'Casa/Plano.md'] : ['Casa/Plano.md']
		);
		expect(await folderPaths(p.ownerId)).not.toContain(`${p.base}Obra`);
	});

	it('after the rename: what came in has its folder', async () => {
		await expectWhole(
			await inOrder(
				() => holdNote(p, 'Obra/Plano.md'),
				() => folderOps.rename(p),
				run
			),
			!isNote
				? ['Casa/Plano.md']
				: put.followsRename
					? ['Casa/Nova.md', 'Casa/Plano.md']
					: ['Casa/Plano.md', 'Obra/Nova.md']
		);
	});
});

describe('a change of a note beside a folder operation', () => {
	let me: string;
	let p: Place;
	beforeEach(async () => {
		p = await ownPlace();
		me = p.personId;
		await ws.writeNote(siteScope(me), 'Obra/Plano.md', 'x');
	});

	it('moves no note out of a folder that is being deleted, and ends in no deadlock', async () => {
		const [deleted, moved] = await inOrder(
			() => holdFolder(p, 'Obra'),
			() => folderOps.delete(p),
			() => other.ws.moveNote(siteScope(me), 'Obra/Plano.md', 'Fora/Plano.md')
		);
		expect([deleted, moved].map(ending)).toEqual(['ok', 'not_found']);
		expect(await withoutFolder(p)).toEqual([]);
	});

	it('moves two notes that link to each other in two processes, and ends in no deadlock', async () => {
		await ws.writeNote(siteScope(me), 'Obra/Outra.md', '[[Obra/Plano]]');
		await ws.writeNote(siteScope(me), 'Obra/Plano.md', '[[Obra/Outra]]');
		const results = await inOrder(
			() => holdPerson(p),
			() => ws.moveNote(siteScope(me), 'Obra/Plano.md', 'Obra/Plano 2.md'),
			() => other.ws.moveNote(siteScope(me), 'Obra/Outra.md', 'Obra/Outra 2.md')
		);
		expect(results.map(ending)).toEqual(['ok', 'ok']);
		const { content } = await ws.readNote(siteScope(me), 'Obra/Plano 2.md');
		expect(content).toBe('[[Obra/Outra 2]]');
	});

	it('locks the notes of a move in the order of their ids, whatever the order they were made in', async () => {
		// Made from the highest id to the lowest, so the order of the table is the opposite one.
		const ids = Array.from({ length: 12 }, () => crypto.randomUUID()).sort();
		for (const [i, id] of [...ids].reverse().entries()) {
			const links = { content: '[[Obra/Plano]]', links: ['Obra/Plano'] };
			await db.insert(note).values({ id, ownerId: me, path: `Liga ${i}.md`, ...links });
		}
		const mine = and(eq(note.ownerId, me), like(note.path, 'Liga %'));
		const free = () =>
			db.transaction(async (tx) => {
				const rows = await tx
					.select({ id: note.id })
					.from(note)
					.where(mine)
					.for('update', { skipLocked: true });
				return rows.map((r) => r.id).sort();
			});
		const release = await hold((tx) =>
			tx.select().from(note).where(eq(note.id, ids[6])).for('update')
		);
		const move = start(ws.moveNote(siteScope(me), 'Obra/Plano.md', 'Obra/Plano 2.md'));
		try {
			await until(async () => (await waiting()) === 1);
			// It has the rows before the one it waits for, and none after it.
			expect(await free()).toEqual(ids.slice(7));
		} finally {
			await release();
		}
		expect(await move.result).toMatchObject({ ok: true, value: { updatedLinks: { length: 12 } } });
	});

	it('renames a folder without a wait for a note that links to it only by a bare name', async () => {
		await ws.writeNote(siteScope(me), 'Nome.md', '[[Plano]]');
		await ws.writeNote(siteScope(me), 'Caminho.md', '[[Obra/Plano]]');
		const release = await holdNote(p, 'Nome.md');
		const rename = start(other.ws.renameFolder(siteScope(me), 'Obra', 'Casa'));
		try {
			await until(async () => rename.done || (await waiting()) === 1);
			expect(rename.done).toBe(true);
		} finally {
			await release();
		}
		expect(await rename.result).toMatchObject({
			ok: true,
			value: { updatedLinks: ['Caminho.md'] }
		});
		expect((await ws.readNote(siteScope(me), 'Nome.md')).content).toBe('[[Plano]]');
	});

	it('moves a note in a share without a wait for a note of the owner outside it', async () => {
		await ws.writeNote(siteScope(me), 'Fora.md', '[[Plano]] e [[Obra/Plano]]');
		const rui = await createUser('Rui');
		await shareAccepted({
			ownerId: me,
			folderId: await folderId(me, 'Obra'),
			email: await emailOf(rui),
			access: 'write'
		});
		const release = await holdNote(p, 'Fora.md');
		const move = start(other.ws.moveNote(siteScope(rui), '@Obra/Plano.md', '@Obra/Plano 2.md'));
		try {
			await until(async () => move.done || (await waiting()) === 1);
			expect(move.done).toBe(true);
		} finally {
			await release();
		}
		expect(await move.result).toMatchObject({ ok: true, value: { updatedLinks: [] } });
	});

	it('writes a note again with its folder when a delete takes the note it was changing', async () => {
		const [deleted, written] = await inOrder(
			() => holdPerson(p),
			() => folderOps.delete(p),
			() => other.ws.writeNote(siteScope(me), 'Obra/Plano.md', 'y')
		);
		expect(deleted).toMatchObject({ ok: true });
		expect(written).toMatchObject({ ok: true, value: { created: true } });
		expect(await withoutFolder(p)).toEqual([]);
		expect(await liveNotes(p)).toEqual(['Obra/Plano.md']);
	});

	it('changes the text of a note without a wait for the folder lock', async () => {
		const release = await holdFolders(me, 'exclusive');
		try {
			const run = start(
				(async () => {
					await other.ws.writeNote(siteScope(me), 'Obra/Plano.md', 'y');
					const edit = { operation: 'append', content: 'z' } as const;
					await other.ws.editNote(siteScope(me), 'Obra/Plano.md', edit);
				})()
			);
			await until(() => Promise.resolve(run.done || other.lock.folderWaits() > 0));
			expect(run.done).toBe(true);
			expect(await run.result).toMatchObject({ ok: true });
		} finally {
			await release();
		}
	});

	it('creates, moves and restores notes of one owner side by side', async () => {
		const id = await deletedNote(p, 'Obra/Velha.md');
		const release = await holdFolders(me, 'shared');
		try {
			const run = start(
				(async () => {
					await other.ws.writeNote(siteScope(me), 'Obra/Nova.md', 'x');
					await other.ws.moveNote(siteScope(me), 'Obra/Nova.md', 'Obra/Outra.md');
					await other.history.restoreFromTrash(me, id);
				})()
			);
			await until(() => Promise.resolve(run.done || other.lock.folderWaits() > 0));
			expect(run.done).toBe(true);
			expect(await run.result).toMatchObject({ ok: true });
		} finally {
			await release();
		}
	});
});

describe.each(['the same process', 'another process'])(
	'a wait for the folder lock in %s',
	(where) => {
		/** The process whose changes wait. The lock is held in the first one. */
		const here = () => (where === 'another process' ? other : { ws, lock });
		const settle = (condition: () => boolean) => until(() => Promise.resolve(condition()));
		let me: string;
		beforeEach(async () => {
			me = await createUser('Ana');
		});

		it('holds no connection: another owner reads and writes beside more waits than the pool has', async () => {
			const { ws, lock } = here();
			const rui = siteScope(await createUser('Rui'));
			await ws.writeNote(rui, 'Lida.md', 'x');
			const release = await holdFolders(me, 'exclusive');
			const paths = Array.from({ length: 15 }, (_, i) => `Outra/N${10 + i}.md`);
			const writes = paths.map((path) => start(ws.writeNote(siteScope(me), path, 'x')));
			try {
				await settle(() => lock.folderWaits() === paths.length);
				const beside = start(
					(async () => {
						await ws.readNote(rui, 'Lida.md');
						await ws.writeNote(rui, 'Nova.md', 'x');
					})()
				);
				await settle(() => beside.done);
				expect(await beside.result).toMatchObject({ ok: true });
				expect(writes.some((w) => w.done)).toBe(false);
			} finally {
				await release();
			}
			expect((await Promise.all(writes.map((w) => w.result))).map(ending)).toEqual(
				paths.map(() => 'ok')
			);
			expect(await folderPaths(me)).toEqual(['Outra']);
			expect(lock.folderWaits()).toBe(0);
		});

		it('holds at most one connection for the exclusive changes of an owner', async () => {
			const { ws, lock } = here();
			const rui = siteScope(await createUser('Rui'));
			await ws.writeNote(rui, 'Lida.md', 'x');
			const release = await holdFolders(me, 'shared');
			const order: number[] = [];
			const changes = Array.from({ length: 15 }, (_, i) =>
				start(
					lock.inOwnerFolders(me, 'exclusive', () => {
						order.push(i);
						return Promise.resolve();
					})
				)
			);
			try {
				// The first one waits in the database, behind the holder.
				await until(async () => (await waiting()) === (where === 'another process' ? 1 : 0));
				await settle(() => lock.folderWaits() === (where === 'another process' ? 14 : 15));
				const read = start(ws.readNote(rui, 'Lida.md'));
				await settle(() => read.done);
				expect(await read.result).toMatchObject({ ok: true });
			} finally {
				await release();
			}
			expect((await Promise.all(changes.map((c) => c.result))).map(ending)).toEqual(
				changes.map(() => 'ok')
			);
			expect(order).toEqual(changes.map((_, i) => i));
		});

		it.each(['shared', 'exclusive'] as const)(
			'ends with busy at its limit, changes nothing and gives its place back (%s)',
			async (mode) => {
				const { lock } = here();
				const change = vi.fn(() => Promise.resolve('changed'));
				const release = await holdFolders(me, mode === 'shared' ? 'exclusive' : 'shared');
				try {
					await expect(lock.inOwnerFolders(me, mode, change, 150)).rejects.toMatchObject({
						code: 'busy',
						message: TURN_BUSY_MESSAGE
					});
					expect(change).not.toHaveBeenCalled();
					expect(lock.folderWaits()).toBe(0);
					if (mode === 'exclusive') {
						// Nothing waits any more, so a shared change goes in beside the holder.
						expect(await lock.inOwnerFolders(me, 'shared', change, 150)).toBe('changed');
					}
				} finally {
					await release();
				}
				expect(await lock.inOwnerFolders(me, mode, change, 150)).toBe('changed');
			}
		);

		it('gives an exclusive change its turn while shared ones keep coming', async () => {
			const { lock: theirs } = here();
			let went = 0;
			let stop = false;
			/** A shared change that ends only when the next one is in or has to wait. */
			const relay = async (): Promise<void> => {
				let next: Promise<void> | undefined;
				await theirs.inOwnerFolders(me, 'shared', async () => {
					const mine = ++went;
					if (stop) return;
					next = relay();
					await settle(() => went > mine || theirs.folderWaits() > 0);
				});
				await next;
			};
			const stream = relay();
			await settle(() => went > 2);
			const exclusive = start(
				lock.inOwnerFolders(me, 'exclusive', () => {
					stop = true;
					return Promise.resolve();
				})
			);
			try {
				await settle(() => exclusive.done);
				expect(await exclusive.result).toMatchObject({ ok: true });
			} finally {
				stop = true;
				await stream;
			}
		});
	}
);

it('limits only the wait for the folder lock, not the rest of the transaction', async () => {
	const me = await createUser('Ana');
	const [before] = await db.execute(sql`select current_setting('lock_timeout') as t`);
	const inside = await lock.inOwnerFolders(me, 'exclusive', async (tx) => {
		const [row] = await tx.execute(sql`select current_setting('lock_timeout') as t`);
		return row;
	});
	expect(inside).toEqual(before);
});

/* What an operation knew before it waited for the folder lock can be old when it goes on. */
describe('a new place for a note that changes while the operation waits', () => {
	const agent = (userId: string): Scope => ({ ...siteScope(userId), agent: true });

	it('is refused to an assistant when a private folder takes the path', async () => {
		const p = await ownPlace();
		const site = siteScope(p.personId);
		await ws.writeNote(site, 'Cofre/Plano.md', 'x');
		await ws.writeNote(site, 'Solta.md', 'x');
		await db
			.update(folder)
			.set({ isPrivate: true })
			.where(and(eq(folder.ownerId, p.ownerId), eq(folder.path, 'Cofre')));
		const rename = () => ws.renameFolder(site, 'Cofre', 'Obra');
		const [renamed, written] = await inOrder(
			() => holdNote(p, 'Cofre/Plano.md'),
			rename,
			() => other.ws.writeNote(agent(p.personId), 'Obra/Nova.md', 'x')
		);
		expect(renamed).toMatchObject({ ok: true });
		expect(written).toMatchObject({ ok: false, error: { code: 'not_found' } });
		expect(await liveNotes(p)).toEqual(['Obra/Plano.md', 'Solta.md']);
	});

	it('is refused to a connection limited to the folder when the folder gets a new name', async () => {
		const p = await ownPlace();
		await ws.writeNote(siteScope(p.personId), 'Obra/Plano.md', 'x');
		await ws.writeNote(siteScope(p.personId), 'Fora/Solta.md', 'x');
		const { scope: limited } = await tokenFor(p.personId, [
			await folderId(p.ownerId, 'Fora'),
			await folderId(p.ownerId, 'Obra')
		]);
		const [renamed, moved] = await inOrder(
			() => holdNote(p, 'Obra/Plano.md'),
			() => folderOps.rename(p),
			() => other.ws.moveNote(limited, 'Fora/Solta.md', 'Obra/Nova.md')
		);
		expect([renamed, moved].map(ending)).toEqual(['ok', 'not_found']);
		expect(await folderPaths(p.ownerId)).toEqual(['Casa', 'Fora']);
		expect(await liveNotes(p)).toEqual(['Casa/Plano.md', 'Fora/Solta.md']);
	});

	it.each([
		{
			name: 'a new note',
			says: 'Note not found: "@Obra/Nova.md"',
			run: (id: string) => other.ws.writeNote(siteScope(id), '@Obra/Nova.md', 'x')
		},
		{
			name: 'a note move',
			says: 'Note not found: "@Obra/Nova.md"',
			run: (id: string) => other.ws.moveNote(siteScope(id), '@Obra/Sub/Solta.md', '@Obra/Nova.md')
		},
		{
			name: 'a new folder',
			says: 'Folder not found: "@Obra/Nova"',
			run: (id: string) => other.ws.createFolder(siteScope(id), '@Obra/Nova')
		}
	])(
		'is refused to the person a folder is shared with when the owner renames it ($name)',
		async (put) => {
			const p = await ownPlace();
			const site = siteScope(p.personId);
			await ws.writeNote(site, 'Obra/Plano.md', 'x');
			await ws.writeNote(site, 'Obra/Sub/Solta.md', 'x');
			const [shared] = await db
				.select({ id: folder.id })
				.from(folder)
				.where(and(eq(folder.ownerId, p.ownerId), eq(folder.path, 'Obra')));
			const rui = await createUser('Rui');
			const [{ email }] = await db.select().from(user).where(eq(user.id, rui));
			await shareAccepted({ ownerId: p.ownerId, folderId: shared.id, email, access: 'write' });

			const [renamed, refused] = await inOrder(
				() => holdNote(p, 'Obra/Plano.md'),
				() => folderOps.rename(p),
				(): Promise<unknown> => put.run(rui)
			);
			expect(renamed).toMatchObject({ ok: true });
			expect(refused).toMatchObject({
				ok: false,
				error: { code: 'not_found', message: put.says }
			});
			// Nothing of the person's appears in the owner's notebook outside the shared folder.
			expect(await folderPaths(p.ownerId)).toEqual(['Casa', 'Casa/Sub']);
			expect(await liveNotes(p)).toEqual(['Casa/Plano.md', 'Casa/Sub/Solta.md']);
		}
	);
});

/* The scope of a request is read before the change waits. The caller can lose its access, or the
 * folder that gives it, while the change waits. */
describe('a change by a caller who loses its access while the change waits', () => {
	/** A caller, what its paths start with, whose notebook it is, and how it loses its access. */
	interface Case {
		scope: Scope;
		seen: string;
		ownerId: string;
		lose: () => Promise<unknown>;
	}

	const TEXT = '# Plano\n\nx';
	const GONE = { code: 'not_found', message: 'No shared folder "@Obra"' };
	const READ_ONLY = { code: 'read_only', message: 'This connection can only read notes' };
	const REVOKED = {
		code: 'forbidden',
		message: 'This connection was revoked or does not exist'
	};
	const SUSPENDED = {
		code: 'forbidden',
		message: 'This account is suspended. Its notes cannot be used now.'
	};
	/** The folder is not at its path any more for the caller. */
	const missing = (path: string, kind: 'Note' | 'Folder') => ({
		code: 'not_found',
		message: `${kind} not found: "${path}"`
	});

	interface Op {
		name: string;
		run: (c: Case) => Promise<unknown>;
		missing: (seen: string) => object;
	}
	/** The operations that put something at a new place. */
	const creates: Op[] = [
		{
			name: 'a new note',
			run: (c) => other.ws.writeNote(c.scope, `${c.seen}Nova.md`, 'x'),
			missing: (seen) => missing(`${seen}Nova.md`, 'Note')
		},
		{
			name: 'a new folder',
			run: (c) => other.ws.createFolder(c.scope, `${c.seen}Nova`),
			missing: (seen) => missing(`${seen}Nova`, 'Folder')
		}
	];
	/** The operations that take the note `Sub/Solta.md` to another place, or its folder. */
	const moves: Op[] = [
		{
			name: 'a note move',
			run: (c) => other.ws.moveNote(c.scope, `${c.seen}Sub/Solta.md`, `${c.seen}Nova.md`),
			missing: (seen) => missing(`${seen}Nova.md`, 'Note')
		},
		{
			name: 'a folder rename',
			run: (c) => other.ws.renameFolder(c.scope, `${c.seen}Sub`, `${c.seen}Nova`),
			missing: (seen) => missing(`${seen}Sub`, 'Folder')
		},
		{
			name: 'a folder delete',
			run: (c) => other.ws.deleteFolder(c.scope, `${c.seen}Sub`),
			missing: (seen) => missing(`${seen}Sub`, 'Folder')
		}
	];
	/** The operations that change the note `Sub/Solta.md` in its place. */
	const changes: Op[] = [
		{
			name: 'an edit',
			run: (c: Case) =>
				other.ws.editNote(c.scope, `${c.seen}Sub/Solta.md`, { operation: 'append', content: 'y' })
		},
		{
			name: 'an edit of a section',
			run: (c: Case) =>
				other.ws.editNote(c.scope, `${c.seen}Sub/Solta.md`, {
					operation: 'append',
					content: 'y',
					section: 'Plano'
				})
		},
		{
			name: 'a write on the note',
			run: (c: Case) => other.ws.writeNote(c.scope, `${c.seen}Sub/Solta.md`, 'y')
		},
		{
			name: 'a note delete',
			run: (c: Case) => other.ws.deleteNote(c.scope, `${c.seen}Sub/Solta.md`)
		}
	].map((op) => ({ ...op, missing: (seen) => missing(`${seen}Sub/Solta.md`, 'Note') }));
	const ops = [...creates, ...moves];

	/** Ana's notebook with `Obra/Sub/Solta.md`. */
	async function notebook(): Promise<{ ana: string; obra: string }> {
		const { ownerId: ana } = await ownPlace();
		await ws.writeNote(siteScope(ana), 'Obra/Sub/Solta.md', TEXT);
		return { ana, obra: await folderId(ana, 'Obra') };
	}

	/** Ana's folder `Obra`, which Rui may write in as `@Obra`. */
	async function shared() {
		const { ana, obra } = await notebook();
		const rui = await createUser('Rui');
		const { share: made } = await shareAccepted({
			ownerId: ana,
			folderId: obra,
			email: await emailOf(rui),
			access: 'write'
		});
		return { ana, obra, rui, shareId: made.id };
	}

	/** A team space with `Sub/Solta.md`, and Rui as a member of the team. */
	async function inTeam() {
		const p = await teamPlace();
		await ws.writeNote(siteScope(p.personId), `${p.seen}Sub/Solta.md`, TEXT);
		const rui = await createUser('Rui');
		const [{ id }] = await db.select().from(team).where(eq(team.ownerUserId, p.ownerId));
		await db
			.insert(teamMember)
			.values({ teamId: id, userId: rui, role: 'member', mountName: p.seen.slice(1, -1) });
		return { p, rui, teamId: id, space: await folderId(p.ownerId, p.base.slice(0, -1)) };
	}

	/** `Obra` gets a new name, and a new folder with the same content takes its path. */
	async function replaceObra(ana: string): Promise<void> {
		for (const table of [folder, note]) {
			await db
				.update(table)
				.set({ path: sql`'Antiga' || substr(${table.path}, 5)` })
				.where(and(eq(table.ownerId, ana), sql`starts_with(${table.path}, 'Obra')`));
		}
		await db.insert(folder).values(['Obra', 'Obra/Sub'].map((path) => ({ ownerId: ana, path })));
		await db.insert(note).values({ ownerId: ana, path: 'Obra/Sub/Solta.md', content: TEXT });
	}

	const suspend = (userId: string) => db.insert(userSuspension).values({ userId });

	const losses: {
		name: string;
		make: () => Promise<Case>;
		says: (op: Op, seen: string) => object;
		/** The loss changes the note itself, so it cannot come while the test holds the note's row. */
		takesNote?: true;
	}[] = [
		{
			name: 'the owner ends the share',
			says: () => GONE,
			make: async () => {
				const { ana, rui, shareId } = await shared();
				const lose = () => revokeShare(ana, shareId);
				return { scope: siteScope(rui), seen: '@Obra/', ownerId: ana, lose };
			}
		},
		{
			name: 'the share is read-only',
			says: () => READ_ONLY,
			make: async () => {
				const { ana, rui, shareId } = await shared();
				const lose = () => db.update(share).set({ access: 'read' }).where(eq(share.id, shareId));
				return { scope: siteScope(rui), seen: '@Obra/', ownerId: ana, lose };
			}
		},
		{
			name: 'another folder takes the path of the shared one',
			takesNote: true,
			says: (op, seen) => op.missing(seen),
			make: async () => {
				const { ana, rui } = await shared();
				const lose = () => replaceObra(ana);
				return { scope: siteScope(rui), seen: '@Obra/', ownerId: ana, lose };
			}
		},
		{
			name: 'an admin removes the person from the team',
			says: (_, seen) => ({
				code: 'not_found',
				message: `No shared folder "${seen.slice(0, -1)}"`
			}),
			make: async () => {
				const { p, rui } = await inTeam();
				const lose = () => removeMember(p.personId, rui);
				return { scope: siteScope(rui), seen: p.seen, ownerId: p.ownerId, lose };
			}
		},
		{
			name: 'the plan of the team ends',
			says: () => READ_ONLY,
			make: async () => {
				const { p, rui, teamId } = await inTeam();
				const lose = () => db.update(team).set({ status: 'lapsed' }).where(eq(team.id, teamId));
				return { scope: siteScope(rui), seen: p.seen, ownerId: p.ownerId, lose };
			}
		},
		{
			name: 'an admin takes the team space from the connections of the person',
			says: (_, seen) => ({
				code: 'not_found',
				message: `No shared folder "${seen.slice(0, -1)}"`
			}),
			make: async () => {
				const { p, rui, space } = await inTeam();
				const { scope } = await tokenFor(rui, [space]);
				const lose = () => revokeMemberConnections(p.personId, rui);
				return { scope, seen: p.seen, ownerId: p.ownerId, lose };
			}
		},
		{
			name: 'the connection is revoked',
			says: () => REVOKED,
			make: async () => {
				const { ana, obra } = await notebook();
				const { id, scope } = await tokenFor(ana, [obra]);
				return { scope, seen: 'Obra/', ownerId: ana, lose: () => revokeConnection(ana, id) };
			}
		},
		{
			name: 'the connection that acts in a shared folder is revoked',
			says: () => REVOKED,
			make: async () => {
				const { ana, obra, rui } = await shared();
				const { id, scope } = await tokenFor(rui, [obra]);
				return { scope, seen: '@Obra/', ownerId: ana, lose: () => revokeConnection(rui, id) };
			}
		},
		{
			name: 'the connection is read-only',
			says: () => READ_ONLY,
			make: async () => {
				const { ana, obra } = await notebook();
				const { id, scope } = await tokenFor(ana, [obra]);
				const lose = () =>
					editConnection({
						userId: ana,
						connectionId: id,
						access: 'read',
						folderIds: [obra],
						recentSignIn: false
					});
				return { scope, seen: 'Obra/', ownerId: ana, lose };
			}
		},
		{
			name: 'the connection loses the folder',
			says: (op, seen) => op.missing(seen),
			make: async () => {
				const { ana, obra } = await notebook();
				await ws.createFolder(siteScope(ana), 'Fora');
				const fora = await folderId(ana, 'Fora');
				const { id, scope } = await tokenFor(ana, [obra, fora]);
				const lose = () =>
					editConnection({
						userId: ana,
						connectionId: id,
						access: 'write',
						folderIds: [fora],
						recentSignIn: false
					});
				return { scope, seen: 'Obra/', ownerId: ana, lose };
			}
		},
		{
			name: 'the connection loses the shared folder',
			says: () => GONE,
			make: async () => {
				const { ana, obra, rui } = await shared();
				await ws.createFolder(siteScope(rui), 'Fora');
				const fora = await folderId(rui, 'Fora');
				const { id, scope } = await tokenFor(rui, [obra, fora]);
				const lose = () =>
					editConnection({
						userId: rui,
						connectionId: id,
						access: 'write',
						folderIds: [fora],
						recentSignIn: false
					});
				return { scope, seen: '@Obra/', ownerId: ana, lose };
			}
		},
		{
			name: 'another folder takes the path of the one the connection has',
			takesNote: true,
			says: (op, seen) => op.missing(seen),
			make: async () => {
				const { ana, obra } = await notebook();
				const { scope } = await tokenFor(ana, [obra]);
				return { scope, seen: 'Obra/', ownerId: ana, lose: () => replaceObra(ana) };
			}
		},
		{
			name: 'the folder of the connection is protected',
			says: () => ({ code: 'read_only', reason: 'protected' }),
			make: async () => {
				const { ana, obra } = await notebook();
				const { scope } = await tokenFor(ana, [obra]);
				const lose = () => setFolderFlagsById(ana, obra, { isProtected: true });
				return { scope, seen: 'Obra/', ownerId: ana, lose };
			}
		},
		{
			name: 'the account of the person is suspended',
			says: () => SUSPENDED,
			make: async () => {
				const { ana } = await notebook();
				return { scope: siteScope(ana), seen: 'Obra/', ownerId: ana, lose: () => suspend(ana) };
			}
		},
		{
			name: 'the account the folder is shared with is suspended',
			says: () => SUSPENDED,
			make: async () => {
				const { ana, rui } = await shared();
				return { scope: siteScope(rui), seen: '@Obra/', ownerId: ana, lose: () => suspend(rui) };
			}
		},
		{
			name: 'the account of the connection is suspended',
			says: () => SUSPENDED,
			make: async () => {
				const { ana, obra } = await notebook();
				const { scope } = await tokenFor(ana, [obra]);
				return { scope, seen: 'Obra/', ownerId: ana, lose: () => suspend(ana) };
			}
		}
	];

	/** Holds the row of a live note of the owner, by the end of its path. */
	const holdRow = (ownerId: string, end: string) =>
		hold((tx) =>
			tx
				.select()
				.from(note)
				.where(and(eq(note.ownerId, ownerId), like(note.path, `%${end}`), isNull(note.deletedAt)))
				.for('update')
		);

	/** Holds the turn of the note in the second process, as an earlier change of it there does. */
	async function holdTurn(ownerId: string, end: string): Promise<() => Promise<void>> {
		const [{ id }] = await db
			.select({ id: note.id })
			.from(note)
			.where(and(eq(note.ownerId, ownerId), like(note.path, `%${end}`)));
		let release!: () => void;
		const released = new Promise<void>((resolve) => (release = resolve));
		const turn = other.turns.inTurn([other.turns.noteKey(id)], () => released);
		return () => {
			release();
			return turn;
		};
	}

	/** The reads of a change before its turn take less; nothing tells when it stands in the line. */
	const inTheLine = () => new Promise<void>((resolve) => setTimeout(resolve, 100));

	/** Every folder, note and version of the notebook. */
	async function content(ownerId: string) {
		return {
			folders: await folderPaths(ownerId),
			notes: await db
				.select({ path: note.path, version: note.version, deletedAt: note.deletedAt })
				.from(note)
				.where(eq(note.ownerId, ownerId))
				.orderBy(note.path),
			versions: await db.$count(
				noteVersion,
				sql`${noteVersion.noteId} in (select id from note where owner_id = ${ownerId})`
			)
		};
	}

	/** The wait for the folder lock: of a shared change outside the database, of an exclusive one in it. */
	const atLock = {
		hold: (c: Case) => holdFolders(c.ownerId, 'exclusive'),
		waits: () => until(async () => other.lock.folderWaits() === 1 || (await waiting()) === 1)
	};
	const atRow = {
		hold: (c: Case) => holdRow(c.ownerId, 'Sub/Solta.md'),
		waits: () => until(async () => (await waiting()) === 1)
	};
	const atTurn = {
		hold: (c: Case) => holdTurn(c.ownerId, 'Sub/Solta.md'),
		waits: inTheLine
	};

	/** Runs the change, takes the access away while it waits, and expects that it changes nothing. */
	async function refused(wait: typeof atLock, c: Case, run: () => Promise<unknown>, error: object) {
		const release = await wait.hold(c);
		let before: unknown;
		const change = start(run());
		try {
			await wait.waits();
			await c.lose();
			before = await content(c.ownerId);
		} finally {
			await release();
		}
		expect(await change.result).toMatchObject({ ok: false, error });
		expect(await content(c.ownerId)).toEqual(before);
	}

	describe.each(losses)('$name', ({ make, says, takesNote }) => {
		it.each(ops)('$name is refused and changes nothing', async (op) => {
			const c = await make();
			await refused(atLock, c, () => op.run(c), says(op, c.seen));
		});

		it.each([...changes, ...moves])(
			'$name that waits for the note is refused and changes nothing',
			async (op) => {
				const c = await make();
				await refused(takesNote ? atTurn : atRow, c, () => op.run(c), says(op, c.seen));
			}
		);
	});

	it.each([...changes, ...moves])('$name reads the access after its turn', async (op) => {
		const { ana, obra } = await notebook();
		const { id, scope } = await tokenFor(ana, [obra]);
		const lose = () => revokeConnection(ana, id);
		const c = { scope, seen: 'Obra/', ownerId: ana, lose };
		await refused(atTurn, c, () => op.run(c), REVOKED);
	});

	it.each(moves.slice(0, 2))(
		'$name that waits for a note with a link to it is refused and changes nothing',
		async (op) => {
			const { ana, obra } = await notebook();
			await ws.writeNote(siteScope(ana), 'Obra/Liga.md', '[[Obra/Sub/Solta]]');
			const { id, scope } = await tokenFor(ana, [obra]);
			const lose = () => revokeConnection(ana, id);
			const c = { scope, seen: 'Obra/', ownerId: ana, lose };
			const atLink = { ...atRow, hold: () => holdRow(ana, 'Liga.md') };
			await refused(atLink, c, () => op.run(c), REVOKED);
		}
	);

	it.each(moves.slice(1))(
		'$name that waits for the row of the folder is refused and changes nothing',
		async (op) => {
			const { ana, obra } = await notebook();
			const { id, scope } = await tokenFor(ana, [obra]);
			const lose = () => revokeConnection(ana, id);
			const c = { scope, seen: 'Obra/', ownerId: ana, lose };
			const p = { ownerId: ana, personId: ana, base: '', seen: '' };
			const atFolder = { ...atRow, hold: () => holdFolder(p, 'Obra/Sub') };
			await refused(atFolder, c, () => op.run(c), REVOKED);
		}
	);

	it.each([undefined, 'Plano'])(
		'an edit with a wrong version answers the loss and not the version (section %s)',
		async (section) => {
			const { ana, obra } = await notebook();
			const { id, scope } = await tokenFor(ana, [obra]);
			const c = { scope, seen: '', ownerId: ana, lose: () => revokeConnection(ana, id) };
			const edit = { operation: 'append' as const, content: 'y', expectedVersion: 7, section };
			await refused(atTurn, c, () => other.ws.editNote(scope, 'Obra/Sub/Solta.md', edit), REVOKED);
		}
	);

	/* A wait would tell that the path holds something. */
	describe('a path the caller cannot see', () => {
		/** The place holds `Priv/Segredo.md`, which the caller cannot see. */
		const places = [
			{
				name: 'outside the folders of a connection',
				make: async (): Promise<Case> => {
					const { ana, obra } = await notebook();
					await ws.writeNote(siteScope(ana), 'Priv/Segredo.md', TEXT);
					const { id, scope } = await tokenFor(ana, [obra]);
					return { scope, seen: '', ownerId: ana, lose: () => revokeConnection(ana, id) };
				}
			},
			{
				name: 'in a private folder of a shared one',
				make: async (): Promise<Case> => {
					const { ana, rui } = await shared();
					await ws.writeNote(siteScope(ana), 'Obra/Priv/Segredo.md', TEXT);
					await setFolderFlagsById(ana, await folderId(ana, 'Obra/Priv'), { isPrivate: true });
					return { scope: siteScope(rui), seen: '@Obra/', ownerId: ana, lose: () => suspend(rui) };
				}
			}
		];
		const secret = (c: Case) => `${c.seen}Priv/Segredo.md`;
		const edit = { operation: 'append' as const, content: 'y' };
		const named: { name: string; kind: 'Note' | 'Folder'; run: Op['run'] }[] = [
			{ name: 'an edit', kind: 'Note', run: (c) => other.ws.editNote(c.scope, secret(c), edit) },
			{
				name: 'an edit of a section',
				kind: 'Note',
				run: (c) => other.ws.editNote(c.scope, secret(c), { ...edit, section: 'Plano' })
			},
			{
				name: 'a write on the note',
				kind: 'Note',
				run: (c) => other.ws.writeNote(c.scope, secret(c), 'y')
			},
			{ name: 'a note delete', kind: 'Note', run: (c) => other.ws.deleteNote(c.scope, secret(c)) },
			{
				name: 'a note move',
				kind: 'Note',
				run: (c) => other.ws.moveNote(c.scope, secret(c), `${c.seen || 'Obra/'}Nova.md`)
			},
			{
				name: 'a folder rename',
				kind: 'Folder',
				run: (c) => other.ws.renameFolder(c.scope, `${c.seen}Priv`, `${c.seen || 'Obra/'}Nova`)
			},
			{
				name: 'a folder delete',
				kind: 'Folder',
				run: (c) => other.ws.deleteFolder(c.scope, `${c.seen}Priv`)
			}
		];
		/** Holds the rows of the folder and of its note, with the note's turn in the second process. */
		async function holdHidden(c: Case) {
			const releaseFolder = await hold((tx) =>
				tx
					.select()
					.from(folder)
					.where(and(eq(folder.ownerId, c.ownerId), like(folder.path, '%Priv')))
					.for('update')
			);
			const releases = [
				releaseFolder,
				await holdRow(c.ownerId, 'Priv/Segredo.md'),
				await holdTurn(c.ownerId, 'Priv/Segredo.md')
			];
			return async () => void (await Promise.all(releases.map((release) => release())));
		}

		describe.each(places)('$name', ({ make }) => {
			it.each(named)('$name answers with no wait', async ({ kind, run }) => {
				const c = await make();
				const before = await content(c.ownerId);
				const release = await holdHidden(c);
				const change = start(run(c));
				try {
					await until(() => Promise.resolve(change.done));
				} finally {
					await release();
				}
				const path = kind === 'Note' ? secret(c) : `${c.seen}Priv`;
				expect(await change.result).toMatchObject({ ok: false, error: missing(path, kind) });
				expect(await content(c.ownerId)).toEqual(before);
			});

			it('a note move answers for its new path first', async () => {
				const c = await make();
				const move = (to: string) => start(other.ws.moveNote(c.scope, secret(c), to)).result;
				const hidden = `${c.seen}Priv/Outra.md`;
				expect(await move(hidden)).toMatchObject({ ok: false, error: missing(hidden, 'Note') });
				expect(await move(`${c.seen || 'Obra/'}.x/Nova.md`)).toMatchObject({
					ok: false,
					error: { code: 'invalid_path' }
				});
			});

			it.each(named)('$name answers the loss of the access first', async ({ run }) => {
				const c = await make();
				await c.lose();
				const error = c.seen ? SUSPENDED : REVOKED;
				expect(await start(run(c)).result).toMatchObject({ ok: false, error });
			});
		});
	});

	/** Expects one transaction: one that finds a note outside its turn rolls back and starts again. */
	async function inOneTransaction(run: () => Promise<unknown>): Promise<void> {
		const transactions = vi.spyOn(other.db, 'transaction');
		try {
			await run();
			expect(transactions).toHaveBeenCalledTimes(1);
		} finally {
			transactions.mockRestore();
		}
	}

	it('a folder rename takes the notes in the recycle bin at once', async () => {
		const p = await ownPlace();
		const id = await deletedNote(p, 'Obra/Velha.md');
		await inOneTransaction(() => other.ws.renameFolder(siteScope(p.personId), 'Obra', 'Casa'));
		const [row] = await db.select({ path: note.path }).from(note).where(eq(note.id, id));
		expect(row.path).toBe('Casa/Velha.md');
	});

	describe('a connection that gets another folder after the start of its request', () => {
		/** The scope of a request from before the connection got `Fora` beside `Obra`. */
		async function widened() {
			const { ana, obra } = await notebook();
			await ws.writeNote(siteScope(ana), 'Fora/Liga.md', '[[Obra/Sub/Solta]]');
			const { id, scope } = await tokenFor(ana, [obra]);
			await editConnection({
				userId: ana,
				connectionId: id,
				access: 'write',
				folderIds: [obra, await folderId(ana, 'Fora')],
				recentSignIn: true
			});
			return { scope, seen: 'Obra/', ownerId: ana, lose: () => Promise.resolve() };
		}

		it('changes a note there', async () => {
			const c = await widened();
			const written = await other.ws.writeNote(c.scope, 'Fora/Liga.md', 'y');
			expect(written).toMatchObject({ created: false });
		});

		it.each([
			{ op: moves[0], link: '[[Obra/Nova]]' },
			{ op: moves[1], link: '[[Obra/Nova/Solta]]' }
		])('takes the notes there with a link at once ($op.name)', async ({ op, link }) => {
			const c = await widened();
			await inOneTransaction(() => op.run(c));
			const read = await ws.readNote(siteScope(c.ownerId), 'Fora/Liga.md');
			expect(read.content).toBe(link);
		});
	});

	describe('the links fix', () => {
		const fix = (c: Case) => () => other.ws.repairMovedLinks(c.scope, `${c.seen}Sub/Solta.md`);

		/** `Sub/Solta.md` gets a link to a note that moved before. */
		async function withMovedLink(scope: Scope, seen: string): Promise<void> {
			await ws.writeNote(scope, `${seen}Velha.md`, 'x');
			await ws.moveNote(scope, `${seen}Velha.md`, `${seen}Nova.md`);
			await ws.writeNote(scope, `${seen}Sub/Solta.md`, '[[Velha]]');
		}

		it('is refused when the account is suspended', async () => {
			const { ana } = await notebook();
			await withMovedLink(siteScope(ana), 'Obra/');
			const c = { scope: siteScope(ana), seen: 'Obra/', ownerId: ana, lose: () => suspend(ana) };
			await refused(atRow, c, fix(c), SUSPENDED);
		});

		it('is refused when an admin removes the person from the team', async () => {
			const { p, rui } = await inTeam();
			await withMovedLink(siteScope(p.personId), p.seen);
			const lose = () => removeMember(p.personId, rui);
			const c = { scope: siteScope(rui), seen: p.seen, ownerId: p.ownerId, lose };
			const error = { message: `No shared folder "${p.seen.slice(0, -1)}"` };
			await refused(atRow, c, fix(c), error);
		});

		it('is refused when the plan of the team ends', async () => {
			const { p, rui, teamId } = await inTeam();
			await withMovedLink(siteScope(p.personId), p.seen);
			const lose = () => db.update(team).set({ status: 'lapsed' }).where(eq(team.id, teamId));
			const c = { scope: siteScope(rui), seen: p.seen, ownerId: p.ownerId, lose };
			await refused(atRow, c, fix(c), READ_ONLY);
		});

		it('is made when the person keeps the access', async () => {
			const { p, rui } = await inTeam();
			await withMovedLink(siteScope(p.personId), p.seen);
			const c = { scope: siteScope(rui), seen: p.seen, ownerId: p.ownerId };
			const release = await holdRow(p.ownerId, 'Sub/Solta.md');
			const change = start(other.ws.repairMovedLinks(c.scope, `${c.seen}Sub/Solta.md`));
			await atRow.waits().finally(release);
			expect(await change.result).toMatchObject({ ok: true, value: { fixed: 1 } });
		});
	});

	/* These have no connection and no mount: only the account of the person can change. */
	describe('when the account of the person is suspended meanwhile', () => {
		/** Runs the change while the test holds the row, and expects that it changes nothing. */
		async function refusedToSuspended(
			held: () => Promise<() => Promise<void>>,
			place: Place,
			run: () => Promise<unknown>
		) {
			const lose = () => suspend(place.personId);
			const c = { scope: siteScope(place.personId), seen: '', ownerId: place.ownerId, lose };
			await refused({ ...atRow, hold: held }, c, run, SUSPENDED);
		}

		const restores = [
			{ name: 'own notebook', place: ownPlace },
			{ name: 'team space', place: teamPlace }
		];

		it.each(restores)('no version comes back ($name)', async ({ name, place }) => {
			const p = await place();
			const site = siteScope(p.personId);
			await ws.writeNote(site, `${p.seen}Obra/Plano.md`, 'antes');
			await ws.writeNote(site, `${p.seen}Obra/Plano.md`, 'depois');
			await refusedToSuspended(
				() => holdNote(p, 'Obra/Plano.md'),
				p,
				() =>
					name === 'team space'
						? other.teams.restoreTeamNoteVersion(p.personId, 'Obra/Plano.md', 1)
						: other.history.restoreVersion(p.personId, 'Obra/Plano.md', 1)
			);
		});

		it.each(restores)(
			'no note comes back from the recycle bin ($name)',
			async ({ name, place }) => {
				const p = await place();
				const id = await deletedNote(p, 'Obra/Velha.md');
				await refusedToSuspended(
					() => hold((tx) => tx.select().from(note).where(eq(note.id, id)).for('update')),
					p,
					() =>
						name === 'team space'
							? other.teams.restoreTeamTrash(p.personId, id)
							: other.history.restoreFromTrash(p.personId, id)
				);
			}
		);

		it('no note goes from the recycle bin for good', async () => {
			const p = await ownPlace();
			const id = await deletedNote(p, 'Obra/Velha.md');
			await refusedToSuspended(
				() => hold((tx) => tx.select().from(note).where(eq(note.id, id)).for('update')),
				p,
				() => other.history.purgeFromTrash(p.personId, id)
			);
		});

		it('no folder with a note in the recycle bin gets a new name', async () => {
			const p = await ownPlace();
			await ws.writeNote(siteScope(p.personId), 'Obra/Plano.md', 'x');
			const id = await deletedNote(p, 'Obra/Velha.md');
			await refusedToSuspended(
				() => hold((tx) => tx.select().from(note).where(eq(note.id, id)).for('update')),
				p,
				() => other.ws.renameFolder(siteScope(p.personId), 'Obra', 'Casa')
			);
		});

		it('no note gets a mark', async () => {
			const p = await ownPlace();
			await ws.writeNote(siteScope(p.personId), 'Obra/Plano.md', 'x');
			await refusedToSuspended(
				() => holdNote(p, 'Obra/Plano.md'),
				p,
				() => other.service.setNoteProtected(p.personId, 'Obra/Plano.md', true)
			);
			expect(
				await ws.canChangeNote({ ...siteScope(p.personId), agent: true }, 'Obra/Plano.md')
			).toBe(true);
		});

		it('no folder gets a mark', async () => {
			const p = await ownPlace();
			await ws.createFolder(siteScope(p.personId), 'Obra');
			const id = await folderId(p.ownerId, 'Obra');
			await refusedToSuspended(
				() => holdFolder(p, 'Obra'),
				p,
				() => other.service.setFolderFlagsById(p.personId, id, { isPrivate: true })
			);
			const [row] = await db.select().from(folder).where(eq(folder.id, id));
			expect(row.isPrivate).toBe(false);
		});

		it('no starter note is made', async () => {
			const p = await ownPlace();
			await ws.writeNote(siteScope(p.personId), 'Obra/Plano.md', 'x');
			await refusedToSuspended(
				() => holdNote(p, 'Obra/Plano.md'),
				p,
				() =>
					other.service.createTemplateNotes(
						p.personId,
						['Obra/Plano.md', 'Obra/Nova.md'].map((path) => ({ path, content: 'x' }))
					)
			);
		});

		it('no folder is shared', async () => {
			const p = await ownPlace();
			await ws.createFolder(siteScope(p.personId), 'Obra');
			const input = {
				ownerId: p.ownerId,
				folderId: await folderId(p.ownerId, 'Obra'),
				email: `${crypto.randomUUID()}@example.test`,
				access: 'read' as const
			};
			await refusedToSuspended(
				() => holdFolders(p.ownerId, 'exclusive'),
				p,
				() => other.sharing.createShare(input)
			);
			expect(await db.$count(share, eq(share.ownerId, p.ownerId))).toBe(0);
		});
	});

	it.each(['a version', 'a note from the recycle bin'])(
		'%s of a team space does not come back when the trial ends meanwhile',
		async (what) => {
			const p = await teamPlace();
			const id = await deletedNote(p, 'Obra/Velha.md');
			await ws.writeNote(siteScope(p.personId), `${p.seen}Obra/Plano.md`, 'x');
			const [{ ends }] = await db
				.select({ ends: team.trialEndsAt })
				.from(team)
				.where(eq(team.ownerUserId, p.ownerId));
			const held = what === 'a version' ? eq(note.ownerId, p.ownerId) : eq(note.id, id);
			// The restore holds the team's row, so the clock ends the trial: only the dates, not the timers.
			const lose = () =>
				Promise.resolve(vi.useFakeTimers({ toFake: ['Date'], now: ends!.getTime() + 1 }));
			const c = { scope: siteScope(p.personId), seen: p.seen, ownerId: p.ownerId, lose };
			await refused(
				{ ...atRow, hold: () => hold((tx) => tx.select().from(note).where(held).for('update')) },
				c,
				() =>
					what === 'a version'
						? other.teams.restoreTeamNoteVersion(p.personId, 'Obra/Plano.md', 1)
						: other.teams.restoreTeamTrash(p.personId, id),
				{ code: 'ended' }
			).finally(() => vi.useRealTimers());
		}
	);

	describe('a caller that keeps its access', () => {
		async function keeps(wait: typeof atLock, op: Op) {
			const { ana, obra, rui } = await shared();
			const { scope } = await tokenFor(rui, [obra]);
			const c = { scope, seen: '@Obra/', ownerId: ana, lose: () => Promise.resolve() };
			const release = await wait.hold(c);
			const change = start(op.run(c));
			await wait.waits().finally(release);
			return change.result;
		}

		it.each(ops)('makes $name after the wait for the folder lock', async (op) => {
			expect(await keeps(atLock, op)).toMatchObject({ ok: true });
		});

		it.each([...changes, ...moves])('makes $name after the wait for the note', async (op) => {
			expect(await keeps(atRow, op)).toMatchObject({ ok: true });
			expect(await keeps(atTurn, op)).toMatchObject({ ok: true });
		});
	});
});

/* The records of a folder change refer to the person who made it, and the deletion of an account
 * holds the person's row while it takes the folders. */
describe('a folder change and the deletion of an account at the same moment', () => {
	const deletionOf = async (userId: string) => {
		const email = await emailOf(userId);
		return () => deleteAccount(db.$client, email);
	};

	/** A share of the person that the deletion locks after the person's row and the team. */
	async function holdShareOf(userId: string) {
		await ws.createFolder(siteScope(userId), 'Partilhada');
		const { share: made } = await createShare({
			ownerId: userId,
			folderId: await folderId(userId, 'Partilhada'),
			email: `${crypto.randomUUID()}@example.test`,
			access: 'read'
		});
		return () => hold((tx) => tx.select().from(share).where(eq(share.id, made.id)).for('update'));
	}

	it('both end when the owner deletes an empty folder meanwhile', async () => {
		const p = await ownPlace();
		await ws.createFolder(siteScope(p.personId), 'Vazia');
		const [gone, deleted] = await inOrder(
			await holdShareOf(p.personId),
			await deletionOf(p.personId),
			() => other.ws.deleteFolder(siteScope(p.personId), 'Vazia', { emptyOnly: true })
		);
		expect([gone, deleted].map(ending)).toEqual(['ok', 'not_found']);
		expect(await folderPaths(p.ownerId)).toEqual([]);
	});

	it('both end when a person deletes an empty folder that someone shares with them', async () => {
		const p = await ownPlace();
		await ws.createFolder(siteScope(p.personId), 'Obra/Vazia');
		const rui = await createUser('Rui');
		await shareAccepted({
			ownerId: p.ownerId,
			folderId: await folderId(p.ownerId, 'Obra'),
			email: await emailOf(rui),
			access: 'write'
		});
		const [gone, deleted] = await inOrder(await holdShareOf(rui), await deletionOf(rui), () =>
			other.ws.deleteFolder(siteScope(rui), '@Obra/Vazia', { emptyOnly: true })
		);
		// The person who asked is gone, so the record of the delete has nobody to refer to.
		expect([gone, deleted].map(ending)).toEqual(['ok', '23503']);
		expect(await folderPaths(p.ownerId)).toEqual(['Obra', 'Obra/Vazia']);
	});

	it('both end when the person declined a share of that folder before', async () => {
		const p = await ownPlace();
		await ws.createFolder(siteScope(p.personId), 'Obra/Vazia');
		const rui = await createUser('Rui');
		await shareAccepted({
			ownerId: p.ownerId,
			folderId: await folderId(p.ownerId, 'Obra'),
			email: await emailOf(rui),
			access: 'write'
		});
		await db.insert(shareDecline).values({
			folderId: await folderId(p.ownerId, 'Obra/Vazia'),
			granteeEmail: await emailOf(rui)
		});
		const [gone, deleted] = await inOrder(await holdShareOf(rui), await deletionOf(rui), () =>
			other.ws.deleteFolder(siteScope(rui), '@Obra/Vazia', { emptyOnly: true })
		);
		expect([gone, deleted].map(ending)).toEqual(['ok', '23503']);
		expect(await folderPaths(p.ownerId)).toEqual(['Obra', 'Obra/Vazia']);
	});

	it('both end when an admin restores a note of the team space meanwhile', async () => {
		const p = await teamPlace();
		const [{ id: teamId }] = await db.select().from(team).where(eq(team.ownerUserId, p.ownerId));
		await db
			.insert(teamMember)
			.values({ teamId, userId: await createUser('Rui'), role: 'admin', mountName: 'Equipa' });
		const id = await deletedNote(p, 'Obra/Velha.md');
		const [restored, gone] = await inOrder<unknown, unknown>(
			() => hold((tx) => tx.select().from(note).where(eq(note.id, id)).for('update')),
			() => other.teams.restoreTeamTrash(p.personId, id),
			await deletionOf(p.personId)
		);
		expect([restored, gone].map(ending)).toEqual(['ok', 'ok']);
		expect(await liveNotes(p)).toEqual(['Obra/Velha.md']);
	});

	/** A new person as a member of the team. */
	async function newMember(p: Place, name: string): Promise<string> {
		const [{ id: teamId }] = await db.select().from(team).where(eq(team.ownerUserId, p.ownerId));
		const userId = await createUser(name);
		const mountName = p.seen.slice(1, -1);
		await db.insert(teamMember).values({ teamId, userId, role: 'member', mountName });
		return userId;
	}

	/** Marks the accounts as deleted before, as after the restore of a backup. */
	const restoredFromBackup = (...ids: string[]) =>
		db.insert(deletedAccount).values(ids.map((id) => ({ idHash: deletedAccountHash(id) })));

	it('logs that a member left after the folder change the deletion waited for', async () => {
		const p = await teamPlace();
		await ws.writeNote(siteScope(p.personId), `${p.seen}Obra/Plano.md`, 'x');
		const rui = await newMember(p, 'Rui');
		const results = await inOrder<unknown, unknown>(
			() => holdNote(p, 'Obra/Plano.md'),
			() => ws.renameFolder(siteScope(rui), `${p.seen}Obra`, `${p.seen}Casa`),
			await deletionOf(rui)
		);
		expect(results.map(ending)).toEqual(['ok', 'ok']);
		const page = await recentTeamEvents(p.personId, 2);
		expect(page.map((e) => e.kind)).toEqual(['member_left', 'folder_renamed']);
		const { csv } = await exportTeamEvents(p.personId);
		const kinds = csv
			.trimEnd()
			.split('\r\n')
			.map((l) => l.split(',')[1]);
		expect(kinds.slice(-2)).toEqual(['folder_renamed', 'member_left']);
	});

	it('does not stop the team while it waits for the own folders of the person', async () => {
		const p = await teamPlace();
		const rui = await newMember(p, 'Rui');
		const deletion = await deletionOf(rui);
		const release = await holdFolders(rui, 'exclusive');
		const gone = start(deletion());
		try {
			await until(async () => (await waiting()) === 1);
			const written = start(other.ws.writeNote(siteScope(p.personId), `${p.seen}Nova.md`, 'x'));
			await until(() => Promise.resolve(written.done));
			expect(await written.result).toMatchObject({ ok: true });
			expect(gone.done).toBe(false);
		} finally {
			await release();
		}
		expect(await gone.result).toMatchObject({ ok: true });
	});

	it('both end when one of two accounts deleted again changes a folder of the other', async () => {
		// The accounts go in the order of their addresses.
		const [first, second] = (await Promise.all(['Ana', 'Rui'].map((n) => createUser(n)))).sort();
		await db
			.update(user)
			.set({ email: `a-${first}@example.test` })
			.where(eq(user.id, first));
		await db
			.update(user)
			.set({ email: `b-${second}@example.test` })
			.where(eq(user.id, second));
		await ws.createFolder(siteScope(second), 'Obra/Vazia');
		await shareAccepted({
			ownerId: second,
			folderId: await folderId(second, 'Obra'),
			email: await emailOf(first),
			access: 'write'
		});
		await restoredFromBackup(first, second);
		const [deleted, gone] = await inOrder<unknown, unknown>(
			() => holdFolder({ ownerId: second, personId: second, base: '', seen: '' }, 'Obra/Vazia'),
			() => ws.deleteFolder(siteScope(first), '@Obra/Vazia', { emptyOnly: true }),
			() => redeleteFromHashes(db.$client)
		);
		expect([deleted, gone].map(ending)).toEqual(['ok', 'ok']);
		expect(await db.$count(user, inArray(user.id, [first, second]))).toBe(0);
	});

	it('all end when members of one team go at once, two of them again', async () => {
		const p = await teamPlace();
		const [ana, rui, eva] = [
			await newMember(p, 'Ana'),
			await newMember(p, 'Rui'),
			await newMember(p, 'Eva')
		];
		await restoredFromBackup(ana, rui);
		const alone = [await deletionOf(eva), await deletionOf(ana)];
		const release = await holdFolders(p.ownerId, 'exclusive');
		const again = start(redeleteFromHashes(db.$client));
		let others: ReturnType<typeof start>[];
		try {
			await until(async () => (await waiting()) === 1);
			others = alone.map((run) => start<unknown>(run()));
			await until(async () => (await waiting()) === 3);
		} finally {
			await release();
		}
		// The account that went with the other deletion is not there any more.
		const results = [await again.result, ...(await Promise.all(others.map((o) => o.result)))];
		expect(results.map(ending)).toEqual(['ok', 'ok', 'not_found']);
		expect(await db.$count(teamMember, eq(teamMember.userId, p.personId))).toBe(1);
		expect(await db.$count(user, inArray(user.id, [ana, rui, eva]))).toBe(0);
	});

	it('starts again when the person changes to another team during the wait', async () => {
		const [from, to] = [await teamPlace(), await teamPlace()];
		const rui = await newMember(from, 'Rui');
		const [{ id: toTeam }] = await db.select().from(team).where(eq(team.ownerUserId, to.ownerId));
		const deletion = await deletionOf(rui);
		const releaseFrom = await holdFolders(from.ownerId, 'exclusive');
		const releaseTo = await holdFolders(to.ownerId, 'exclusive');
		const gone = start(deletion());
		try {
			await until(async () => (await waiting()) === 1);
			await db.update(teamMember).set({ teamId: toTeam }).where(eq(teamMember.userId, rui));
			await releaseFrom();
			// It waits for the space of the new team, with no row of the person locked.
			await until(async () => gone.done || (await waiting()) === 1);
			expect(gone.done).toBe(false);
			await db.transaction((tx) =>
				tx.select().from(user).where(eq(user.id, rui)).for('update', { noWait: true })
			);
		} finally {
			await releaseFrom();
			await releaseTo();
		}
		expect(await gone.result).toMatchObject({ ok: true });
	});
});

describe('a new share and a folder delete at the same moment', () => {
	let p: Place;
	let email: string;
	let folderId: string;
	beforeEach(async () => {
		p = await ownPlace();
		await ws.writeNote(siteScope(p.personId), 'Obra/Plano.md', 'x');
		const [row] = await db.select().from(folder).where(eq(folder.ownerId, p.ownerId));
		folderId = row.id;
		email = `${await createUser('Rui')}@example.test`;
	});

	it('refuses the share of a folder that a delete takes, as an unknown folder', async () => {
		const [deleted, shared] = await inOrder(
			() => holdNote(p, 'Obra/Plano.md'),
			() => folderOps.delete(p),
			() => other.sharing.createShare({ ownerId: p.ownerId, folderId, email, access: 'read' })
		);
		expect(deleted).toMatchObject({ ok: true });
		expect(shared).toMatchObject({
			ok: false,
			error: { code: 'not_found', message: 'Unknown folder' }
		});
	});

	it('refuses the delete of a folder that a new share takes', async () => {
		const [shared, deleted] = await inOrder(
			() => holdPerson(p),
			() => createShare({ ownerId: p.ownerId, folderId, email, access: 'read' }),
			() => other.ws.deleteFolder(siteScope(p.personId), 'Obra')
		);
		expect(shared).toMatchObject({ ok: true });
		expect(deleted).toMatchObject({ ok: false, error: { code: 'forbidden', reason: 'shared' } });
		expect(await db.select().from(share).where(eq(share.folderId, folderId))).toHaveLength(1);
		expect(await liveNotes(p)).toEqual(['Obra/Plano.md']);
	});
});

describe('a folder made private beside a change that puts a share under it', () => {
	const refusal = { ok: false, error: { code: 'forbidden', reason: 'private_share' } };
	let p: Place;
	let email: string;
	let parentId: string;
	beforeEach(async () => {
		p = await ownPlace();
		await ws.createFolder(siteScope(p.personId), 'Obra/Casa');
		parentId = await folderId(p.ownerId, 'Obra');
		email = await emailOf(await createUser('Rui'));
	});

	const newShare = async (path: string) => ({
		ownerId: p.ownerId,
		folderId: await folderId(p.ownerId, path),
		email,
		access: 'read' as const
	});
	/** The folders that are shared, with whether a folder above them is private. */
	const shares = async () => {
		const rows = await db
			.select({ path: folder.path })
			.from(share)
			.innerJoin(folder, eq(folder.id, share.folderId))
			.where(eq(share.ownerId, p.ownerId));
		const marked = await db
			.select({ path: folder.path })
			.from(folder)
			.where(and(eq(folder.ownerId, p.ownerId), eq(folder.isPrivate, true)));
		return rows.map(({ path }) => ({
			path,
			underPrivate: marked.some((f) => path.startsWith(`${f.path}/`))
		}));
	};

	it('refuses the new share when the mark comes first', async () => {
		const input = await newShare('Obra/Casa');
		const [marked, shared] = await inOrder(
			() => holdFolder(p, 'Obra'),
			() => setFolderFlagsById(p.personId, parentId, { isPrivate: true }),
			() => other.sharing.createShare(input)
		);
		expect(marked).toEqual({ ok: true, value: true });
		expect(shared).toMatchObject({
			ok: false,
			error: { code: 'private', message: 'A private folder cannot be shared' }
		});
		expect(await shares()).toEqual([]);
	});

	it('refuses the mark when the new share comes first', async () => {
		const input = await newShare('Obra/Casa');
		const [shared, marked] = await inOrder(
			() => holdPerson(p),
			() => createShare(input),
			() => other.service.setFolderFlagsById(p.personId, parentId, { isPrivate: true })
		);
		expect(shared).toMatchObject({ ok: true });
		expect(marked).toMatchObject(refusal);
		expect(await shares()).toEqual([{ path: 'Obra/Casa', underPrivate: false }]);
	});

	it('refuses one of the two when they start together', async () => {
		const input = await newShare('Obra/Casa');
		const results = await Promise.all([
			start(createShare(input)).result,
			start(other.service.setFolderFlagsById(p.personId, parentId, { isPrivate: true })).result
		]);
		expect(results.filter((r) => r.ok)).toHaveLength(1);
		expect((await shares()).filter((s) => s.underPrivate)).toEqual([]);
	});

	it('refuses the mark when a shared folder moves in first', async () => {
		await ws.writeNote(siteScope(p.personId), 'Jardim/Plano.md', 'x');
		await createShare(await newShare('Jardim'));
		const [moved, marked] = await inOrder(
			() => holdNote(p, 'Jardim/Plano.md'),
			() => ws.renameFolder(siteScope(p.personId), 'Jardim', 'Obra/Jardim'),
			() => other.service.setFolderFlagsById(p.personId, parentId, { isPrivate: true })
		);
		expect(moved).toMatchObject({ ok: true });
		expect(marked).toMatchObject(refusal);
		expect(await shares()).toEqual([{ path: 'Obra/Jardim', underPrivate: false }]);
	});

	it('refuses a share of the folder itself when its mark comes first', async () => {
		const input = await newShare('Obra');
		const [marked, shared] = await inOrder(
			() => holdFolder(p, 'Obra'),
			() => setFolderFlagsById(p.personId, parentId, { isPrivate: true }),
			() => other.sharing.createShare(input)
		);
		expect(marked).toEqual({ ok: true, value: true });
		expect(shared).toMatchObject({ ok: false, error: { code: 'private' } });
		expect(await shares()).toEqual([]);
	});

	it('refuses the mark on a folder that is itself shared first', async () => {
		const input = await newShare('Obra');
		const [shared, marked] = await inOrder(
			() => holdPerson(p),
			() => createShare(input),
			() => other.service.setFolderFlagsById(p.personId, parentId, { isPrivate: true })
		);
		expect(shared).toMatchObject({ ok: true });
		expect(marked).toMatchObject(refusal);
		const [row] = await db.select().from(folder).where(eq(folder.id, parentId));
		expect(row.isPrivate).toBe(false);
	});

	it('does not count a share that the person declined', async () => {
		const { share: made } = await createShare(await newShare('Obra/Casa'));
		await db.update(share).set({ status: 'declined' }).where(eq(share.id, made.id));
		expect(await setFolderFlagsById(p.personId, parentId, { isPrivate: true })).toBe(true);
	});

	it('protects a folder that holds a share, and takes a private mark away', async () => {
		await createShare(await newShare('Obra/Casa'));
		await db.update(folder).set({ isPrivate: true }).where(eq(folder.id, parentId));
		expect(await setFolderFlagsById(p.personId, parentId, { isProtected: true })).toBe(true);
		expect(await setFolderFlagsById(p.personId, parentId, { isPrivate: false })).toBe(true);
	});
});

/* A share that the person puts in one of their folders takes a path of their notebook, so it
 * excludes every change that puts something there (decision 0164). */
describe('a place given to a share beside another change of the person’s folders', () => {
	let p: Place;
	let site: Scope;
	let ana: string;
	let shareId: string;
	beforeEach(async () => {
		p = await ownPlace();
		site = siteScope(p.personId);
		ana = await createUser('Rui');
		await ws.writeNote(siteScope(ana), 'Obra/Plano.md', 'da partilha');
		const made = await shareAccepted({
			ownerId: ana,
			folderId: await folderId(ana, 'Obra'),
			email: await emailOf(p.personId),
			access: 'write'
		});
		shareId = made.share.id;
		await ws.createFolder(site, 'Projetos');
		await ws.writeNote(site, 'Solta.md', 'x');
		await ws.writeNote(site, 'Outra/Nota.md', 'x');
	});

	const place = (scope = site, process: Pick<Process, 'ws'> = { ws }, parent = 'Projetos') =>
		process.ws.placeSharedFolder(scope, '@Obra', parent);
	const root = async (scope = site) =>
		(await ws.listFolders(scope)).find((f) => f.shared)?.shared?.root ?? null;
	const holdShare = () =>
		hold((tx) => tx.select().from(share).where(eq(share.id, shareId)).for('update'));
	/** What the person has of their own at the place in `Projetos` or under it. */
	const inThePlace = async () =>
		[...(await liveNotes(p)), ...(await folderPaths(p.ownerId))].filter((path) =>
			/^Projetos\/Obra(\.md|\/|$)/i.test(path)
		);

	const takes: {
		name: string;
		prepare: () => Promise<(process: Pick<Process, 'ws' | 'history' | 'service'>) => unknown>;
		/** How it ends after the share took the place. */
		ends: 'exists' | 'ok';
		/** What the first one of the two waits for. */
		held?: () => Promise<() => Promise<void>>;
	}[] = [
		{
			name: 'a new note under the place',
			ends: 'exists',
			prepare: () => Promise.resolve((o) => o.ws.writeNote(site, 'Projetos/Obra/Nova.md', 'x'))
		},
		{
			name: 'a new note with the name of the share',
			ends: 'exists',
			prepare: () => Promise.resolve((o) => o.ws.writeNote(site, 'Projetos/obra.md', 'x'))
		},
		{
			name: 'a note move',
			ends: 'exists',
			prepare: () =>
				Promise.resolve((o) => o.ws.moveNote(site, 'Solta.md', 'Projetos/Obra/Nova.md'))
		},
		{
			name: 'a new folder',
			ends: 'exists',
			prepare: () => Promise.resolve((o) => o.ws.createFolder(site, 'Projetos/Obra'))
		},
		{
			name: 'a folder move',
			ends: 'exists',
			held: () => holdFolder(p, 'Outra'),
			prepare: () => Promise.resolve((o) => o.ws.renameFolder(site, 'Outra', 'Projetos/Obra'))
		},
		{
			name: 'a restore',
			ends: 'ok',
			prepare: async () => {
				const id = await deletedNote(p, 'Projetos/Obra/Velha.md');
				await ws.deleteFolder(site, 'Projetos/Obra');
				return (o) => o.history.restoreFromTrash(p.personId, id);
			}
		},
		{
			name: 'the starter notes',
			ends: 'ok',
			prepare: () =>
				Promise.resolve((o) =>
					o.service.createTemplateNotes(p.personId, [
						{ path: 'Projetos/Obra/Guia.md', content: 'x' }
					])
				)
		}
	];

	describe.each(takes)('$name', (take) => {
		let run: Awaited<ReturnType<typeof take.prepare>>;
		beforeEach(async () => {
			run = await take.prepare();
		});

		it('finds the path taken when the share comes first', async () => {
			const results = await inOrder<unknown, unknown>(
				holdShare,
				() => place(),
				() => Promise.resolve(run(other))
			);
			expect(results.map(ending)).toEqual(['ok', take.ends]);
			expect(await root()).toBe('Projetos/Obra');
			expect(await inThePlace()).toEqual([]);
		});

		it('keeps the share out when it comes first', async () => {
			const here = { ws, history: await import('./history'), service: await import('./service') };
			const results = await inOrder<unknown, unknown>(
				take.held ?? (() => holdPerson(p)),
				() => Promise.resolve(run(here)),
				() => place(site, other)
			);
			expect(results.map(ending)).toEqual(['ok', 'exists']);
			expect(await root()).toBe('@Obra');
			expect(await inThePlace()).not.toEqual([]);
		});
	});

	it('goes along with a rename of its folder that comes second', async () => {
		const results = await inOrder<unknown, unknown>(
			holdShare,
			() => place(),
			() => other.ws.renameFolder(site, 'Projetos', 'Casa')
		);
		expect(results.map(ending)).toEqual(['ok', 'ok']);
		expect(await root()).toBe('Casa/Obra');
	});

	it.each([
		{ name: 'rename', change: () => ws.renameFolder(site, 'Projetos', 'Casa') },
		{ name: 'delete', change: () => ws.deleteFolder(site, 'Projetos') }
	])('finds no folder after a $name of it that came first', async ({ change }) => {
		const results = await inOrder<unknown, unknown>(
			() => holdFolder(p, 'Projetos'),
			change,
			() => place(site, other)
		);
		expect(results.map(ending)).toEqual(['ok', 'not_found']);
		expect(await root()).toBe('@Obra');
	});

	it('goes back to the default place with a delete that comes second, and nothing is lost', async () => {
		const results = await inOrder<unknown, unknown>(
			holdShare,
			() => place(),
			() => other.ws.deleteFolder(site, 'Projetos')
		);
		expect(results.map(ending)).toEqual(['ok', 'ok']);
		expect(await root()).toBe('@Obra');
		expect((await ws.readNote(site, '@Obra/Plano.md')).content).toBe('da partilha');
	});

	it('keeps its folder from a delete of an empty one that comes second', async () => {
		const results = await inOrder<unknown, unknown>(
			holdShare,
			() => place(),
			() => other.ws.deleteFolder(site, 'Projetos', { emptyOnly: true })
		);
		expect(results[0]).toMatchObject({ ok: true });
		expect(results[1]).toMatchObject({ ok: false });
		expect(await root()).toBe('Projetos/Obra');
	});

	it('ends in one of two places that are given at the same moment', async () => {
		const results = await inOrder<unknown, unknown>(
			holdShare,
			() => place(),
			() => place(site, other, 'Outra')
		);
		expect(results.map(ending)).toEqual(['ok', 'ok']);
		expect(await root()).toBe('Outra/Obra');
	});

	it('is read by the rights an assistant has after the wait', async () => {
		const all = await createApiToken({
			userId: p.personId,
			name: 'Script',
			access: 'write',
			folderIds: 'all'
		});
		const scope = (await scopeForApiToken(all.token))!;
		const release = await holdFolders(p.ownerId, 'shared');
		const placed = start(place(scope, other));
		try {
			await until(async () => (await waiting()) === 1);
			await revokeConnection(p.personId, all.connection.id);
		} finally {
			await release();
		}
		expect((await placed.result).ok).toBe(false);
		expect(await root()).toBe('@Obra');
	});

	it('is refused to an assistant when the folder becomes private first', async () => {
		const id = await folderId(p.ownerId, 'Projetos');
		const results = await inOrder<unknown, unknown>(
			() => holdFolder(p, 'Projetos'),
			() => setFolderFlagsById(p.personId, id, { isPrivate: true }),
			() => place({ ...site, agent: true }, other)
		);
		expect(results.map(ending)).toEqual(['ok', 'not_found']);
		expect(await root()).toBe('@Obra');
	});
});

describe('the new name of a share beside another change', () => {
	let p: Place;
	let site: Scope;
	let ana: string;
	let shareId: string;
	beforeEach(async () => {
		p = await ownPlace();
		site = siteScope(p.personId);
		ana = await createUser('Rui');
		await ws.writeNote(siteScope(ana), 'Obra/Plano.md', 'da partilha');
		const made = await shareAccepted({
			ownerId: ana,
			folderId: await folderId(ana, 'Obra'),
			email: await emailOf(p.personId),
			access: 'write'
		});
		shareId = made.share.id;
		await ws.createFolder(site, 'Projetos');
	});

	const root = async () => (await ws.listFolders(site)).find((f) => f.shared)?.shared?.root ?? null;
	const holdShare = (id = shareId) =>
		hold((tx) => tx.select().from(share).where(eq(share.id, id)).for('update'));
	/** The owner's rename is made, and the share does not follow it yet. */
	const renamed = async () => {
		await db.update(folder).set({ path: 'Quinta' }).where(eq(folder.ownerId, ana));
		await db.update(share).set({ renamePending: true }).where(eq(share.id, shareId));
	};

	it('leaves the path to a folder of the recipient that came first', async () => {
		await ws.placeSharedFolder(site, '@Obra', 'Projetos');
		await renamed();
		const results = await inOrder<unknown, unknown>(
			() => holdPerson(p),
			() => ws.createFolder(site, 'Projetos/Quinta'),
			() => other.ownerRename.followRenames()
		);
		expect(results.map(ending)).toEqual(['ok', 'ok']);
		expect(await root()).toBe('Projetos/Quinta (Rui)');
	});

	it('keeps the path from a folder of the recipient that comes second', async () => {
		await ws.placeSharedFolder(site, '@Obra', 'Projetos');
		await renamed();
		const results = await inOrder<unknown, unknown>(
			holdShare,
			() => followRenames(),
			() => other.ws.createFolder(site, 'Projetos/Quinta')
		);
		expect(results.map(ending)).toEqual(['ok', 'exists']);
		expect(await root()).toBe('Projetos/Quinta');
	});

	it.each(['the place first', 'the name first'])('comes with a new place (%s)', async (order) => {
		await renamed();
		const place = (o: Pick<Process, 'ws'>) => () =>
			o.ws.placeSharedFolder(site, '@Obra', 'Projetos');
		const results =
			order === 'the place first'
				? await inOrder<unknown, unknown>(holdShare, place({ ws }), () =>
						other.ownerRename.followRenames()
					)
				: await inOrder<unknown, unknown>(holdShare, () => followRenames(), place(other));
		expect(results.map(ending)).toEqual(['ok', 'ok']);
		expect(await root()).toBe('Projetos/Quinta');
	});

	it.each(['the answer first', 'the rename first'])(
		'reaches a share that the recipient accepts meanwhile (%s)',
		async (order) => {
			await ws.writeNote(siteScope(ana), 'Jardim/Rosas.md', 'x');
			const { share: waits } = await createShare({
				ownerId: ana,
				folderId: await folderId(ana, 'Jardim'),
				email: await emailOf(p.personId),
				access: 'read'
			});
			const accept = (o: Pick<Process, 'sharing'>) => () =>
				o.sharing.acceptShare(p.personId, waits.id);
			const rename = (o: Pick<Process, 'ws'>) => () =>
				o.ws.renameFolder(siteScope(ana), 'Jardim', 'Horta');
			const results =
				order === 'the answer first'
					? await inOrder<unknown, unknown>(
							() => holdShare(waits.id),
							accept({ sharing: await import('#lib/server/sharing/sharing.ts') }),
							rename(other)
						)
					: await inOrder<unknown, unknown>(
							() => holdShare(waits.id),
							rename({ ws }),
							accept(other)
						);
			expect(results.map(ending)).toEqual(['ok', 'ok']);
			expect((await ws.readNote(site, '@Horta/Rosas.md')).path).toBe('@Horta/Rosas.md');
			const [row] = await db.select().from(share).where(eq(share.id, waits.id));
			expect(row).toMatchObject({ mountName: 'Horta', renamePending: false });
		}
	);

	it('is the last one of two renames that the recipient is too busy to follow', async () => {
		const pathNow = async () => (await folderPaths(ana))[0];
		const release = await holdFolders(p.ownerId, 'shared');
		try {
			const first = start(ws.renameFolder(siteScope(ana), 'Obra', 'Quinta'));
			await until(async () => (await pathNow()) === 'Quinta');
			const second = start(other.ws.renameFolder(siteScope(ana), 'Quinta', 'Monte'));
			await until(async () => (await pathNow()) === 'Monte');
			expect(await root()).toBe('@Obra');
			await release();
			expect([await first.result, await second.result].map(ending)).toEqual(['ok', 'ok']);
		} finally {
			await release();
		}
		expect(await root()).toBe('@Monte');
		expect((await ws.readNote(site, '@Obra/Plano.md')).path).toBe('@Monte/Plano.md');
	});

	it('is that of a rename which ends while the share takes the one before it', async () => {
		await renamed();
		const results = await inOrder<unknown, unknown>(
			holdShare,
			() => ws.renameFolder(siteScope(ana), 'Quinta', 'Monte'),
			() => other.ownerRename.followRenames()
		);
		expect(results.map(ending)).toEqual(['ok', 'ok']);
		expect(await root()).toBe('@Monte');
	});

	it('comes to both of two people who share with each other and rename at the same moment', async () => {
		await ws.writeNote(site, 'Barco/Vela.md', 'x');
		await shareAccepted({
			ownerId: p.personId,
			folderId: await folderId(p.personId, 'Barco'),
			email: await emailOf(ana),
			access: 'write'
		});
		for (const [n, [hers, his]] of [
			['Obra', 'Barco'],
			['Obra1', 'Barco1'],
			['Obra2', 'Barco2']
		].entries()) {
			const release = [
				await hold((tx) =>
					tx
						.select()
						.from(folder)
						.where(and(eq(folder.ownerId, ana), eq(folder.path, hers)))
						.for('update')
				),
				await holdFolder(p, his)
			];
			const changes = [
				start(ws.renameFolder(siteScope(ana), hers, `Obra${n + 1}`)),
				start(other.ws.renameFolder(site, his, `Barco${n + 1}`))
			];
			await until(async () => (await waiting()) === 2);
			await Promise.all(release.map((r) => r()));
			expect((await Promise.all(changes.map((c) => c.result))).map(ending)).toEqual(['ok', 'ok']);
			expect(await root()).toBe(`@Obra${n + 1}`);
			expect((await ws.listFolders(siteScope(ana))).find((f) => f.shared)?.path).toBe(
				`@Barco${n + 1}`
			);
		}
	});
});

/* A restore by a team's admin locks the team's row first, and a note change writes an audit row
 * that refers to it last. */
describe('a team restore and a note change in the space at the same moment', () => {
	let p: Place;
	let site: Scope;
	beforeEach(async () => {
		p = await teamPlace();
		site = siteScope(p.personId);
		await ws.writeNote(site, `${p.seen}Obra/Plano.md`, 'antes');
	});

	it.each([
		{
			name: 'a new text',
			change: () => ws.writeNote(site, `${p.seen}Obra/Plano.md`, 'depois'),
			ends: 'ok',
			leaves: ['Obra/Plano.md']
		},
		{
			name: 'a delete',
			change: () => ws.deleteNote(site, `${p.seen}Obra/Plano.md`),
			ends: 'not_found',
			leaves: []
		}
	])('both end when a version comes back beside $name', async ({ change, ends, leaves }) => {
		const results = await inOrder<unknown, unknown>(
			() => holdPerson(p),
			change,
			() => other.teams.restoreTeamNoteVersion(p.personId, 'Obra/Plano.md', 1)
		);
		expect(results.map(ending)).toEqual(['ok', ends]);
		expect(await liveNotes(p)).toEqual(leaves);
	});

	it('both end when a restore and a new note make the same folder again', async () => {
		const id = await deletedNote(p, 'Obra/Velha.md');
		await folderOps.delete(p);
		const results = await inOrder<unknown, unknown>(
			() => holdPerson(p),
			() => ws.writeNote(site, `${p.seen}Obra/Nova.md`, 'x'),
			() => restoreTeamTrash(p.personId, id)
		);
		expect(results.map(ending)).toEqual(['ok', 'ok']);
		expect(await liveNotes(p)).toEqual(['Obra/Nova.md', 'Obra/Velha.md']);
		expect(await withoutFolder(p)).toEqual([]);
	});
});
