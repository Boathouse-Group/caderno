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
}

/**
 * The warnings as one value: the form posts the value it showed, and the server moves the
 * folder only when it matches the warnings it finds. Empty when there is nothing to say.
 */
export function moveWarningKey(w: FolderMoveWarnings | undefined): string {
	const said = Object.entries(w ?? {})
		.filter(([, value]) => value)
		.sort(([a], [b]) => (a < b ? -1 : 1));
	return said.length === 0 ? '' : JSON.stringify(said);
}
