import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { db } from '#lib/server/db/index.ts';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The first key of the lock on an owner's folders; the second one comes from the owner's id. */
export const OWNER_FOLDERS_LOCK_ID = 7_100_403;

/**
 * Takes the lock on an owner's folders for the rest of the transaction.
 *
 * - `exclusive`: a folder rename, move or delete, and a new share. They run one after the other,
 *   and beside no holder of the shared lock.
 * - `shared`: every change that puts a live note or a new folder in a folder (a new note, a note
 *   move, a restore, starter notes, a new folder). They run side by side.
 *
 * It comes before any row lock of the transaction: the holder of the exclusive lock waits for
 * row locks, so a holder of one that waited here could wait for it in a circle. Whatever the
 * change depends on is read after it. A change of the text of a note does not take it. Two
 * owners whose ids give the same key only wait for each other.
 */
export async function lockOwnerFolders(
	tx: Tx,
	ownerId: string,
	mode: 'shared' | 'exclusive'
): Promise<void> {
	const key = createHash('sha256').update(ownerId).digest().readInt32BE(0);
	const take = sql.raw(
		mode === 'shared' ? 'pg_advisory_xact_lock_shared' : 'pg_advisory_xact_lock'
	);
	await tx.execute(sql`select ${take}(${OWNER_FOLDERS_LOCK_ID}::int, ${key}::int)`);
}
