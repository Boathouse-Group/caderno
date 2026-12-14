/**
 * A share follows the name its owner gives the folder (decision 0165). The rename only marks the
 * shares of the folder, in its own transaction (`markRenamed`). Then each recipient's share takes
 * the new name in a transaction of its own, under the lock on that person's folders, where nothing
 * of the owner's is held any more: two people who share with each other never wait in a circle. A
 * mark that stays, because the process stopped or the person's folders were busy, is taken up at
 * the next start and by the tick.
 */
import { and, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { mountKey } from '#lib/notes/mount-path.ts';
import { db } from '#lib/server/db/index.ts';
import { folder, share, shareFormerName } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { NoteError } from '#lib/server/notes/scope.ts';
import { TURN_BUSY_MESSAGE } from '#lib/server/notes/turns.ts';
import { inOwnerFolders, isLockTimeout, limitWaits } from './lock.ts';
import { nameOfShare, retryOnMountClash } from './sharing.ts';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** How many earlier names of a share still open it. The owner chooses them, and every read of the recipient's loads them. */
export const FORMER_NAMES_MAX = 50;

/** How long a rename waits in all for the folders of the recipients. The tick takes up the rest. */
const FOLLOW_BUDGET_MS = 5000;

/** How long it waits for the folders of one recipient, and then for the rows of its shares, so that a busy one leaves time for the rest. */
const RECIPIENT_WAIT_MS = 500;

/** Marks the shares of a folder that got a new name, also those that wait for an answer. */
export async function markRenamed(tx: Tx, folderId: string): Promise<void> {
	await tx
		.update(share)
		.set({ renamePending: true })
		.where(and(eq(share.folderId, folderId), inArray(share.status, ['pending', 'accepted'])));
}

/**
 * Gives every marked share the name its folder has now, or only those of one folder. Returns how
 * many it took up. It never throws: a share it could not take up keeps its mark. A recipient whose
 * folders are busy is left for the next call, with all the shares of that person. The order is
 * random, so when the busy ones use all the time, the others still get their turn in a later call.
 */
export async function followRenames(
	folderId?: string,
	budgetMs = FOLLOW_BUDGET_MS
): Promise<number> {
	const deadline = Date.now() + budgetMs;
	let done = 0;
	try {
		const marked = await db
			.select({ id: share.id, granteeId: share.granteeId })
			.from(share)
			.where(
				and(
					eq(share.renamePending, true),
					eq(share.status, 'accepted'),
					folderId === undefined ? undefined : eq(share.folderId, folderId)
				)
			)
			.orderBy(sql`random()`);
		const busy = new Set<string>();
		for (const { id, granteeId } of marked) {
			const wait = Math.min(deadline - Date.now(), RECIPIENT_WAIT_MS);
			if (wait <= 0) break;
			if (granteeId === null || busy.has(granteeId)) continue;
			try {
				await retryOnMountClash(() =>
					inOwnerFolders(
						granteeId,
						'exclusive',
						async (tx) => {
							// The waits for the rows end with the wait for the folders, which stay held meanwhile.
							await limitWaits(tx, Math.min(deadline - Date.now(), RECIPIENT_WAIT_MS));
							try {
								await takeName(tx, granteeId, id);
							} catch (err) {
								if (isLockTimeout(err)) throw new NoteError('busy', TURN_BUSY_MESSAGE);
								throw err;
							}
						},
						wait
					)
				);
				done++;
			} catch (err) {
				if (err instanceof NoteError && err.code === 'busy') busy.add(granteeId);
				logger.warn({ err, shareId: id }, 'a share does not follow the name of its folder yet');
			}
		}
	} catch (err) {
		logger.error({ err }, 'the shares of renamed folders were not read');
	}
	return done;
}

async function takeName(tx: Tx, granteeId: string, shareId: string): Promise<void> {
	// Before the folder's name is read: a rename that commits after this marks the share again.
	const [held] = await tx
		.select({
			mount: share.mountName,
			skillsMount: share.skillsMountName,
			in: share.parentFolderId
		})
		.from(share)
		.where(and(eq(share.id, shareId), eq(share.status, 'accepted'), eq(share.renamePending, true)))
		.for('update');
	if (!held?.mount) return;
	const { mount } = held;
	const [holder] = held.in
		? await tx.select({ path: folder.path }).from(folder).where(eq(folder.id, held.in))
		: [];
	const { name, fits } = await nameOfShare(tx, granteeId, shareId, holder?.path ?? null);
	if (!fits || name === mount) {
		await tx.update(share).set({ renamePending: false }).where(eq(share.id, shareId));
		return;
	}
	await tx
		.update(share)
		.set({ mountName: name, skillsMountName: held.skillsMount ?? mount, renamePending: false })
		.where(eq(share.id, shareId));
	if (mountKey(name) === mountKey(mount)) return;
	const replacedAt = new Date();
	await tx
		.insert(shareFormerName)
		.values({ shareId, name: mount, replacedAt })
		.onConflictDoUpdate({
			target: [shareFormerName.shareId, shareFormerName.name],
			set: { replacedAt }
		});
	const kept = tx
		.select({ name: shareFormerName.name })
		.from(shareFormerName)
		.where(eq(shareFormerName.shareId, shareId))
		.orderBy(desc(shareFormerName.replacedAt))
		.limit(FORMER_NAMES_MAX);
	await tx
		.delete(shareFormerName)
		.where(and(eq(shareFormerName.shareId, shareId), notInArray(shareFormerName.name, kept)));
}
