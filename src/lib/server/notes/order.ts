/** The order of a person's sidebar, saved on their account, so it is the same on every device. */
import { eq } from 'drizzle-orm';
import { FOLDER_POSITIONS, NOTE_ORDERS, type NoteOrder, type TreeOrder } from '#lib/notes/order.ts';
import { db } from '#lib/server/db/index.ts';
import { notebookPreference } from '#lib/server/db/schema.ts';
import type { NoteTime } from './service';

/** The time of a note each order uses; by name uses none. */
export const ORDER_TIME: Record<NoteOrder, NoteTime | undefined> = {
	name: undefined,
	changed: 'updatedAt',
	created: 'createdAt'
};

/** The saved choices; the default for one that is not there or that this release does not know. */
export async function treeOrder(userId: string): Promise<TreeOrder> {
	const [row] = await db
		.select({
			order: notebookPreference.noteOrder,
			folderPosition: notebookPreference.folderPosition
		})
		.from(notebookPreference)
		.where(eq(notebookPreference.userId, userId));
	return {
		order: NOTE_ORDERS.find((known) => known === row?.order) ?? NOTE_ORDERS[0],
		folderPosition:
			FOLDER_POSITIONS.find((known) => known === row?.folderPosition) ?? FOLDER_POSITIONS[0]
	};
}

/** Saves only the choices given: the others keep their saved value. */
export async function setTreeOrder(userId: string, choice: Partial<TreeOrder>): Promise<void> {
	// Drizzle leaves an undefined column out of the update.
	const saved = {
		noteOrder: choice.order,
		folderPosition: choice.folderPosition,
		updatedAt: new Date()
	};
	await db
		.insert(notebookPreference)
		.values({ userId, ...saved, noteOrder: choice.order ?? NOTE_ORDERS[0] })
		.onConflictDoUpdate({ target: notebookPreference.userId, set: saved });
}
