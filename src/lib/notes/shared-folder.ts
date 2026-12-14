import { m } from '#lib/paraglide/messages.js';
import { readablePath } from './mount-path';

/** What a folder of the notebook belongs to when it is someone else's: a share, or the team space. */
export type SharedKind = 'share' | 'team';

export interface SharedFolder {
	kind: SharedKind;
	ownerName: string;
	/** The path of the shared folder itself, above or at the folder that has this. */
	root: string;
}

/** A folder by its path, with whose it is when it is in a shared folder or the team space. */
export interface FolderRef {
	/** For a form that adds to the folder: an old page must not add to another one at its path. */
	id?: string;
	path: string;
	shared?: SharedFolder | null;
}

/** A folder a connection or token can be limited to. */
export interface ScopeChoice {
	id: string;
	path: string;
	notes: number;
	/** When a note in the folder last changed. */
	lastUsed: Date | null;
	kind: SharedKind | null;
}

/**
 * The folder's path where only text fits (a select, a joined list): whose it is goes with it,
 * since a folder of one's own can have the same name.
 */
export function folderLabel({ path, shared }: FolderRef): string {
	return withOwner(readablePath(path), shared);
}

/** A folder's name or path as it is read, with whose it is when it is shared. */
export function withOwner(folder: string, shared: SharedFolder | null | undefined): string {
	if (!shared) return folder;
	return shared.kind === 'team'
		? m.folder_label_team({ folder })
		: m.folder_label_share({ folder, owner: shared.ownerName });
}
