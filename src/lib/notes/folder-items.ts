import { m } from '#lib/paraglide/messages.js';

export interface FolderItem {
	value: string;
	label: string;
}

/**
 * The choices of a folder select: the top of the notebook, when offered (not for a note inside
 * a shared folder), then each folder by its path. The top submits an empty value.
 */
export function folderItems(folders: string[], top = true): FolderItem[] {
	return [
		...(top ? [{ value: '', label: m.notes_folder_top() }] : []),
		...folders.map((path) => ({ value: path, label: path }))
	];
}
