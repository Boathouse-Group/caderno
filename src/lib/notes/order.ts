/**
 * How the sidebar's tree orders folders and notes: by name, or by last change. The person's
 * choice is on their account (`src/lib/server/notes/order.ts`); by name without one.
 */
export const NOTE_ORDERS = ['name', 'changed'] as const;
export type NoteOrder = (typeof NOTE_ORDERS)[number];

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
}

/** Names the collator holds equal ("2" and "02") go by path, so the order never depends on the input. */
export function byName(a: Ordered, b: Ordered): number {
	return names.compare(a.name, b.name) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

/** The newest first; what has no time comes last, and equal times go by name. */
export function byLastChange(a: Ordered, b: Ordered): number {
	if (a.changed === b.changed) return byName(a, b);
	if (a.changed === undefined) return 1;
	if (b.changed === undefined) return -1;
	return b.changed - a.changed;
}
