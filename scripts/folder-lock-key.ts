// The PostgreSQL advisory lock on the folders of an owner, for the app (`inOwnerFolders` in
// src/lib/server/sharing/lock.ts) and for the deletion of an account (account-deletion.ts).
// Erasable TypeScript only: Node runs it inside the image as it is.
import { createHash } from 'node:crypto';

/** The first key of the lock; the second one comes from the owner's id. */
export const OWNER_FOLDERS_LOCK_ID = 7_100_403;

/** The second key of the lock. Two owners whose ids give the same key wait for each other. */
export function ownerFoldersKey(ownerId: string): number {
	return createHash('sha256').update(ownerId).digest().readInt32BE(0);
}
