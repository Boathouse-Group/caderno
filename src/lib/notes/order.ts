/**
 * How the sidebar's tree orders folders and notes: by name or by last change, and where the
 * folders go. The person's choices are on their account (`src/lib/server/notes/order.ts`). The
 * first value of each list is the one without a choice.
 */
export const NOTE_ORDERS = ['name', 'changed'] as const;
export type NoteOrder = (typeof NOTE_ORDERS)[number];

/** The folders of a level before its notes, after them, or in one list with them. */
export const FOLDER_POSITIONS = ['first', 'last', 'mixed'] as const;
export type FolderPosition = (typeof FOLDER_POSITIONS)[number];

export interface TreeOrder {
	order: NoteOrder;
	folderPosition: FolderPosition;
}

/**
 * Names as a person reads them: a letter with an accent beside its base letter, and numbers by
 * their value. The locale is fixed, so the server and every browser give the same order.
 */
const names = new Intl.Collator('en', { numeric: true });

interface Ordered {
	path: string;
	name: string;
	/** When it last changed, in milliseconds. A folder without notes and a built-in skill have none. */
	changed?: number;
	/** What is inside a folder; a note has none. */
	items?: unknown[];
}

const foldersFirst = (a: Ordered, b: Ordered) => Number(!a.items) - Number(!b.items);

/**
 * Names the collator holds equal ("2" and "02") go by path, a folder before a note, so the order
 * never depends on the input.
 */
function byName(a: Ordered, b: Ordered): number {
	return (
		names.compare(a.name, b.name) ||
		foldersFirst(a, b) ||
		(a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
	);
}

/** The newest first; what has no time comes last, and equal times go by name. */
function byLastChange(a: Ordered, b: Ordered): number {
	if (a.changed === b.changed) return byName(a, b);
	if (a.changed === undefined) return 1;
	if (b.changed === undefined) return -1;
	return b.changed - a.changed;
}

/** Compares two folders or notes of the same level of the tree. */
export function compareItems({ order, folderPosition }: TreeOrder) {
	const compare = order === 'changed' ? byLastChange : byName;
	const side = { first: 1, last: -1, mixed: 0 }[folderPosition];
	return (a: Ordered, b: Ordered): number => side * foldersFirst(a, b) || compare(a, b);
}
