import { z } from 'zod';

export const noteEditSchema = z.object({
	content: z.string().max(1_000_000),
	version: z.int().min(0),
	/**
	 * The note the form was loaded with: a save to another note at the same path is a conflict.
	 * A page loaded before the form carried it posts none, and then only the version is checked.
	 */
	noteId: z.uuid().optional()
});

const itemName = z.string().trim().min(1).max(200);

/** A new note or folder on the site: its name, and the folder it goes in ('' for the top). */
export const createItemSchema = z.object({
	name: itemName,
	folder: z.string().max(600).default('')
});

/** A note's new name and folder. */
export const moveNoteSchema = createItemSchema;

/** Marks (`true`) or unmarks a note as a favourite; on the note's own page the path is the page's. */
export const favouriteSchema = z.object({
	value: z.boolean(),
	path: z.string().max(600).default('')
});

/**
 * A folder's new name and the folder it goes in ('' for the top), with the warnings the
 * person saw for that place (`moveWarningKey`).
 */
export const moveFolderSchema = z.object({
	name: itemName,
	parent: z.string().max(600).default(''),
	confirm: z.string().max(1000).default('')
});

export type NoteSaveMessage =
	| { kind: 'saved' }
	| { kind: 'conflict' }
	| { kind: 'too_large' }
	| { kind: 'storage_full'; shared: boolean }
	| { kind: 'error' };
