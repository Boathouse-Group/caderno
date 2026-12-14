import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';

/**
 * What moving a folder to another place changes for others, said before the person confirms.
 * Worked out on the server for each place the folder can go: `folderMoveWarnings` for one of the
 * person's own, `placeWarnings` for one shared with them.
 */
export interface FolderMoveWarnings {
	/** The folder leaves a private folder: assistants will see it. */
	leavesPrivate: boolean;
	/** The name of the shared folder the move puts it in, when it was not inside it before. */
	intoShare: string | null;
	/** A shared folder goes into a private folder: assistants will no longer see it. */
	entersPrivate?: boolean;
	/** A shared folder goes into a protected folder: assistants will only read it. */
	entersProtected?: boolean;
	/** A shared folder leaves a protected folder: assistants will be able to change it. */
	leavesProtected?: boolean;
	/** Connections limited to some folders that will see a shared folder at its new place, by name. */
	seenBy?: string[];
	/** Connections limited to some folders that saw a shared folder only where it was, by name. */
	lostBy?: string[];
}

/** Why a folder shared with the person cannot go anywhere else. */
export type NoPlace =
	/** The person has no folder that can take it. */
	| 'no_folder'
	/** Its name is the one of the folders that hold rules. */
	| 'named_skills';

/**
 * The warnings as one value: the form posts the value it showed, and the server moves the
 * folder only when it matches the warnings it finds. Empty when there is nothing to say.
 */
export function moveWarningKey(w: FolderMoveWarnings | undefined): string {
	const said = Object.entries(w ?? {})
		.filter(([, value]) => (Array.isArray(value) ? value.length > 0 : value))
		.sort(([a], [b]) => (a < b ? -1 : 1));
	return said.length === 0 ? '' : JSON.stringify(said);
}

/** A folder shared with the person that goes back to the top when the folder around it is deleted. */
export interface HeldShare {
	name: string;
	warnings: FolderMoveWarnings;
}

/**
 * The warnings of the delete dialog as one value, posted and compared as `moveWarningKey`. A share
 * with nothing to say about assistants is not in it.
 */
export function heldWarningsKey(held: HeldShare[]): string {
	const said = held
		.map(({ name, warnings }) => [name, moveWarningKey(warnings)])
		.filter(([, key]) => key !== '');
	return said.length === 0 ? '' : JSON.stringify(said);
}

/** Names in quotes, as a list in the language of the person. */
export function quotedNames(names: string[]): string {
	return new Intl.ListFormat(getLocale()).format(names.map((name) => `"${name}"`));
}

/** The warnings as the sentences the person reads, each with a name for it. */
export function moveWarningTexts(
	w: FolderMoveWarnings | undefined
): { id: string; text: string }[] {
	if (!w) return [];
	const { seenBy = [], lostBy = [] } = w;
	const said: [id: string, text: string | false | null | undefined][] = [
		['private', w.leavesPrivate && m.notes_move_folder_leaves_private()],
		['hidden', w.entersPrivate && m.shared_move_enters_private()],
		['read', w.entersProtected && m.shared_move_enters_protected()],
		['write', w.leavesProtected && m.shared_move_leaves_protected()],
		[
			'seen',
			seenBy.length > 0 &&
				m.shared_move_seen_by({ count: seenBy.length, names: quotedNames(seenBy) })
		],
		[
			'lost',
			lostBy.length > 0 &&
				m.shared_move_lost_by({ count: lostBy.length, names: quotedNames(lostBy) })
		],
		['share', w.intoShare && m.notes_move_folder_into_share({ folder: w.intoShare })]
	];
	return said.flatMap(([id, text]) => (text ? [{ id, text }] : []));
}
