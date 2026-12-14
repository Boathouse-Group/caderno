import { createHash } from 'node:crypto';
import type { FolderMoveWarnings, HeldShare } from '#lib/notes/folder-move.ts';

/*
 * The warnings of a dialog as one value: the page gets it with the warnings, the form posts it, and
 * the server makes the change only when it matches the warnings it finds. Empty when there is
 * nothing to say. A hash, because the warnings name connections and there can be many of them.
 */

const hash = (said: unknown[]): string =>
	said.length === 0 ? '' : createHash('sha256').update(JSON.stringify(said)).digest('base64url');

/** What a move to another place changes for others. */
export function moveWarningKey(w: FolderMoveWarnings | undefined): string {
	return hash(
		Object.entries(w ?? {})
			.filter(([, value]) => (Array.isArray(value) ? value.length > 0 : value))
			.sort(([a], [b]) => (a < b ? -1 : 1))
	);
}

/** What a delete changes for the shares in the folder. One with nothing to say is not in it. */
export function heldWarningsKey(held: HeldShare[]): string {
	return hash(
		held
			.map(({ name, warnings }) => [name, moveWarningKey(warnings)])
			.filter(([, key]) => key !== '')
	);
}
