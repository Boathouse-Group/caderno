import { z } from 'zod';
import { FOLDER_POSITIONS, NOTE_ORDERS } from '#lib/notes/order.ts';

const noteIdSchema = z.uuid();

export const noteEditSchema = z.object({
	content: z.string().max(1_000_000),
	version: z.int().min(0),
	/**
	 * The note the form was loaded with: a save to another note at the same path is a conflict.
	 * A page loaded before the form carried it posts no field, and then only the version is checked.
	 * A field that is present but empty or invalid is a stale form (`isStaleNoteId`).
	 */
	noteId: noteIdSchema.optional()
});

/** True when the form carries a `noteId` field that is not a valid id. */
export function isStaleNoteId(data: FormData): boolean {
	return data.has('noteId') && !noteIdSchema.safeParse(data.get('noteId')).success;
}

/**
 * The id of the note or folder a form showed. A different one at its path now, and none from a page
 * older than the field, are both answered as gone, so any text is valid here.
 */
const shownId = z.string().max(100).default('');

const itemName = z.string().trim().min(1).max(200);

/** A new note or folder on the site: its name, and the folder it goes in ('' for the top). */
export const createItemSchema = z.object({
	name: itemName,
	folder: z.string().max(600).default(''),
	folderId: shownId
});

/** A note's new name and folder. */
export const moveNoteSchema = createItemSchema.omit({ folderId: true }).extend({ noteId: shownId });

export const deleteNoteSchema = z.object({ noteId: shownId });

/** Marks (`true`) or unmarks a note as a favourite; on the note's own page the path is the page's. */
export const favouriteSchema = z.object({
	value: z.boolean(),
	path: z.string().max(600).default('')
});

/**
 * The order of the sidebar's tree: a post carries only what the person chose. Optional so that a
 * choice that is not there stays so: a required one would read as the first.
 */
export const treeOrderSchema = z.object({
	order: z.enum(NOTE_ORDERS).optional(),
	folderPosition: z.enum(FOLDER_POSITIONS).optional()
});

/**
 * A folder's new name and the folder it goes in ('' for the top), with the warnings the
 * person saw for that place (`moveWarningKey`). It is only compared, so it has no limit of its own.
 */
export const moveFolderSchema = z.object({
	name: itemName,
	parent: z.string().max(600).default(''),
	folderId: shownId,
	confirm: z.string().default('')
});

/** The place of a folder shared with the person: its name belongs to its owner. */
export const placeFolderSchema = moveFolderSchema.omit({ name: true });

/** A delete of a folder, with what the person saw that it changes (`heldWarningsKey`). */
export const deleteFolderSchema = moveFolderSchema.pick({ folderId: true, confirm: true });

export type NoteSaveMessage =
	| { kind: 'saved' }
	| { kind: 'conflict' }
	/** No note at the path any more: moved or deleted somewhere else. */
	| { kind: 'gone' }
	| { kind: 'too_large' }
	| { kind: 'storage_full'; shared: boolean }
	/** Another change of the note held its turn too long: nothing was stored. */
	| { kind: 'busy' }
	| { kind: 'error' };
