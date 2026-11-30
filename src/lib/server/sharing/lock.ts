import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { db } from '#lib/server/db/index.ts';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The first key of the lock on an owner's shares; the second one comes from the owner's id. */
export const OWNER_SHARES_LOCK_ID = 7_100_403;

/**
 * Takes the lock on an owner's shares and folder paths for the rest of the transaction. A new
 * share and a folder rename or move of the same owner take it as their first statement, before
 * any row lock, so they run one after the other and each overlap check sees what the other
 * one did. Two owners whose ids give the same key only wait for each other.
 */
export async function lockOwnerShares(tx: Tx, ownerId: string): Promise<void> {
	const key = createHash('sha256').update(ownerId).digest().readInt32BE(0);
	await tx.execute(sql`select pg_advisory_xact_lock(${OWNER_SHARES_LOCK_ID}::int, ${key}::int)`);
}
