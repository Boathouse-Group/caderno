/** The order of a person's sidebar, saved on their account, so it is the same on every device. */
import { eq } from 'drizzle-orm';
import { NOTE_ORDERS, type NoteOrder } from '#lib/notes/order.ts';
import { db } from '#lib/server/db/index.ts';
import { notebookPreference } from '#lib/server/db/schema.ts';

/** The saved order; by name without one, or with a value this release does not know. */
export async function noteOrder(userId: string): Promise<NoteOrder> {
	const [row] = await db
		.select({ order: notebookPreference.noteOrder })
		.from(notebookPreference)
		.where(eq(notebookPreference.userId, userId));
	return NOTE_ORDERS.find((order) => order === row?.order) ?? 'name';
}

export async function setNoteOrder(userId: string, order: NoteOrder): Promise<void> {
	const saved = { noteOrder: order, updatedAt: new Date() };
	await db
		.insert(notebookPreference)
		.values({ userId, ...saved })
		.onConflictDoUpdate({ target: notebookPreference.userId, set: saved });
}
