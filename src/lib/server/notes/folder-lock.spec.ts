import { and, eq, isNull, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hold, start, until, waiting } from '../../../../tests/helpers/locks';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { folder, note, share, team, teamMember, user } from '#lib/server/db/schema.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import * as lock from '#lib/server/sharing/lock.ts';
import { createShare } from '#lib/server/sharing/sharing.ts';
import { createTeam, restoreTeamTrash, teamFor } from '#lib/server/teams/teams.ts';
import { siteScope, type Scope } from './scope';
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
		teams: await import('#lib/server/teams/teams.ts'),
		sharing: await import('#lib/server/sharing/sharing.ts'),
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
		const limited = { ...agent(p.personId), folderPaths: ['Fora', 'Obra'] };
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
