/**
 * A person's favourite notes. Each person has their own, in their notebook and in the shared
 * folders and team space they can open. A favourite points at the note's id, so it follows
 * renames and moves, waits while the note is in the recycle bin and goes when the note is
 * deleted for good or the person's account is deleted. Every read goes through the workspace,
 * so only notes the person can read now are ever shown, and nothing of the others leaks.
 */
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { favourite } from '#lib/server/db/schema.ts';
import { noteNameFromPath } from '#lib/markdown/extract.ts';
import { NoteError, siteScope } from './scope';
import { noteIdAt, notesByIds, type NoteSummary } from './workspace';

/** Marks or unmarks a note the person can read; not_found for any other path. */
export async function setFavourite(userId: string, path: string, on: boolean): Promise<void> {
	const noteId = await noteIdAt(siteScope(userId), path);
	if (on) {
		await db.insert(favourite).values({ userId, noteId }).onConflictDoNothing();
	} else {
		await db
			.delete(favourite)
			.where(and(eq(favourite.userId, userId), eq(favourite.noteId, noteId)));
	}
}

/** The person's favourites they can read now, at the path they see, by name. */
export async function listFavourites(userId: string): Promise<NoteSummary[]> {
	const rows = await db
		.select({ noteId: favourite.noteId })
		.from(favourite)
		.where(eq(favourite.userId, userId));
	const notes = await notesByIds(
		siteScope(userId),
		rows.map((r) => r.noteId)
	);
	return notes
		.map(({ path, updatedAt, size, version }) => ({ path, updatedAt, size, version }))
		.sort(
			(a, b) =>
				noteNameFromPath(a.path).localeCompare(noteNameFromPath(b.path)) ||
				a.path.localeCompare(b.path)
		);
}

/** Whether a note the person can read is one of their favourites. */
export async function isFavourite(userId: string, path: string): Promise<boolean> {
	let noteId: string;
	try {
		noteId = await noteIdAt(siteScope(userId), path);
	} catch (err) {
		if (err instanceof NoteError) return false;
		throw err;
	}
	return isFavouriteId(userId, noteId);
}

/** `isFavourite` for the id of a note the caller read for the person. */
export async function isFavouriteId(userId: string, noteId: string): Promise<boolean> {
	const [row] = await db
		.select({ noteId: favourite.noteId })
		.from(favourite)
		.where(and(eq(favourite.userId, userId), eq(favourite.noteId, noteId)));
	return Boolean(row);
}
