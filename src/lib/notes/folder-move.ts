/**
 * What moving a folder to another place changes for others, said before the person confirms.
 * Worked out on the server for each place the folder can go (`folderMoveWarnings`).
 */
export interface FolderMoveWarnings {
	/** The folder leaves a private folder: assistants will see it. */
	leavesPrivate: boolean;
	/** The name of the shared folder the move puts it in, when it was not inside it before. */
	intoShare: string | null;
}

/**
 * The warnings as one value: the form posts the value it showed, and the server moves the
 * folder only when it matches the warnings it finds. Empty when there is nothing to say.
 */
export function moveWarningKey(w: FolderMoveWarnings | undefined): string {
	if (!w || (!w.leavesPrivate && w.intoShare === null)) return '';
	return JSON.stringify([w.leavesPrivate, w.intoShare]);
}
