import { m } from '#lib/paraglide/messages.js';
import { folderLabel, type FolderRef } from './shared-folder';

export interface FolderItem {
	value: string;
	label: string;
}

/**
 * The choices of a folder select: the top of the notebook, when offered (not for a note inside
 * a shared folder), then each folder by its path, with whose it is when it is shared. The top
 * submits an empty value.
 */
export function folderItems(folders: FolderRef[], top = true): FolderItem[] {
	return [
		...(top ? [{ value: '', label: m.notes_folder_top() }] : []),
		...folders.map((folder) => ({ value: folder.path, label: folderLabel(folder) }))
	];
}
