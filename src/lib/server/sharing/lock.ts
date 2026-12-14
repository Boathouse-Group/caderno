import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { logger } from '#lib/server/logger.ts';
import { NoteError } from '#lib/server/notes/scope.ts';
import { TURN_BUSY_MESSAGE, TURN_WAIT_MS } from '#lib/server/notes/turns.ts';
import { OWNER_FOLDERS_LOCK_ID, ownerFoldersKey } from '../../../../scripts/folder-lock-key.ts';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Mode = 'shared' | 'exclusive';

/** The longest pause between two tries of the shared lock. */
const MAX_PAUSE_MS = 250;

/** A change in the line of a key, from the moment it asks until it ends. */
interface Place {
	mode: Mode;
	in: boolean;
	enter: () => void;
}

/** The changes of this process per key, in the order they came. */
const lines = new Map<number, Place[]>();

/** How many changes of this process wait for a lock on folders. They hold no connection. */
let waits = 0;

export function folderWaits(): number {
	return waits;
}

/** Lets in the first place of the line, and with a shared one every shared one right after it. */
function letIn(line: Place[]): void {
	for (const [i, place] of line.entries()) {
		if (place.mode === 'exclusive' && i > 0) return;
		if (!place.in) {
			place.in = true;
			place.enter();
		}
		if (place.mode === 'exclusive') return;
	}
}

function busy(mode: Mode, waitMs: number): NoteError {
	logger.warn({ mode, waitMs, waits }, 'a change gave up waiting for the folders of its owner');
	return new NoteError('busy', TURN_BUSY_MESSAGE);
}

/** Waits for a place at the key in this process, and returns what gives it back. */
async function takePlace(key: number, mode: Mode, waitMs: number): Promise<() => void> {
	const line = lines.get(key) ?? [];
	lines.set(key, line);
	let enter!: () => void;
	const entered = new Promise<'in'>((resolve) => (enter = () => resolve('in')));
	const place: Place = { mode, in: false, enter };
	const leave = () => {
		line.splice(line.indexOf(place), 1);
		if (line.length === 0) lines.delete(key);
		letIn(line);
	};
	line.push(place);
	letIn(line);
	if (place.in) return leave;
	waits++;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<'late'>((resolve) => (timer = setTimeout(resolve, waitMs, 'late')));
	const came = await Promise.race([entered, late]);
	clearTimeout(timer);
	waits--;
	if (came === 'late') {
		leave();
		throw busy(mode, waitMs);
	}
	return leave;
}

/** Limits every wait for a lock in the rest of this transaction, or until the limit is set again. */
export async function limitWaits(tx: Tx, ms: number): Promise<void> {
	const limit = String(Math.max(1, Math.ceil(ms)));
	await tx.execute(sql`select set_config('lock_timeout', ${limit}, true)`);
}

/** Whether a statement ended because it waited too long for a lock (55P03, lock_not_available). */
export function isLockTimeout(err: unknown): boolean {
	return (err as { cause?: { code?: string } }).cause?.code === '55P03';
}

/**
 * Takes the exclusive lock, waiting for it at most `left` of the `waitMs` in all. Only this
 * statement has the limit: the row locks after it wait as those of any other change do.
 */
async function lockExclusive(tx: Tx, key: number, left: number, waitMs: number): Promise<void> {
	await limitWaits(tx, left);
	try {
		await tx.execute(sql`select pg_advisory_xact_lock(${OWNER_FOLDERS_LOCK_ID}::int, ${key}::int)`);
	} catch (err) {
		if (isLockTimeout(err)) throw busy('exclusive', waitMs);
		throw err;
	}
	await tx.execute(sql`set local lock_timeout to default`);
}

async function tryShared(tx: Tx, key: number): Promise<boolean> {
	const [row] = await tx.execute<{ ok: boolean }>(
		sql`select pg_try_advisory_xact_lock_shared(${OWNER_FOLDERS_LOCK_ID}::int, ${key}::int) as ok`
	);
	return row.ok;
}

/**
 * Runs `change` in a transaction that holds the lock on an owner's folders from its first
 * statement to its end. Only the deletion of an account takes the lock in another way, also
 * first (`lockFolders` in scripts/account-deletion.ts), so no caller takes it late.
 *
 * - `exclusive`: a folder rename, move or delete, a new share, a folder made private, and a place
 *   given to a share, on the folders of its recipient. They run one after the other, and beside no
 *   holder of the shared lock.
 * - `shared`: every change that puts a live note or a new folder in a folder (a new note, a note
 *   move, a restore, starter notes, a new folder). They run side by side.
 *
 * The lock comes before any row lock: the holder of the exclusive lock waits for row locks, so a
 * holder of one that waited here could wait for it in a circle. Whatever the change depends on is
 * read inside `change`. Two owners whose ids give the same key wait for each other.
 *
 * A change that waits holds no database connection, so the people who read meanwhile keep the
 * pool. In this process the changes of a key stand in a line. Across processes a shared change
 * tries the lock and gives its connection back between two tries, and an exclusive one waits in
 * PostgreSQL: that is one connection per key and process, and it makes the later tries of the
 * shared changes fail, so it gets its turn. After `waitMs` in all, the change fails with `busy`
 * and nothing changed.
 *
 * Call it inside the turn of the notes (`notes/turns.ts`), never around one: `change` waits for
 * no turn, so the line and the turns never wait for each other.
 */
export async function inOwnerFolders<T>(
	ownerId: string,
	mode: Mode,
	change: (tx: Tx) => Promise<T>,
	waitMs = TURN_WAIT_MS
): Promise<T> {
	const key = ownerFoldersKey(ownerId);
	const deadline = Date.now() + waitMs;
	const leave = await takePlace(key, mode, waitMs);
	let waiting = false;
	const setWaiting = (now: boolean) => {
		waits += Number(now) - Number(waiting);
		waiting = now;
	};
	try {
		for (let pause = MAX_PAUSE_MS / 16; ; pause = Math.min(pause * 2, MAX_PAUSE_MS)) {
			const done = await db.transaction(async (tx) => {
				if (mode === 'exclusive') await lockExclusive(tx, key, deadline - Date.now(), waitMs);
				else if (!(await tryShared(tx, key))) return null;
				setWaiting(false);
				return { value: await change(tx) };
			});
			if (done) return done.value;
			const left = deadline - Date.now();
			if (left <= 0) throw busy(mode, waitMs);
			setWaiting(true);
			// Not every waiting change at the same instant.
			const next = pause * (0.5 + Math.random() / 2);
			await new Promise((resolve) => setTimeout(resolve, Math.min(next, left)));
		}
	} finally {
		setWaiting(false);
		leave();
	}
}
