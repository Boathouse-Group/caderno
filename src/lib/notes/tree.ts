import { folderName } from './mount-path';
import { compareItems, type TreeOrder } from './order';
import type { SharedFolder } from './shared-folder';
import { SKILLS_FOLDER } from './skills';

export interface TreeNote {
	path: string;
	name: string;
	/** When it last changed or was created, in milliseconds, only in the order that uses it. */
	time?: number;
	/** A built-in skill, shown in the root Skills folder: not a note, it opens `/skills/<name>`. */
	builtIn?: boolean;
}

export interface TreeFolder {
	path: string;
	name: string;
	/** The newest time of any note inside it, at any depth, only in an order by time. */
	time?: number;
	isPrivate: boolean;
	/** Whose it is, only on the shared folder or team space itself: what is inside shows no mark. */
	shared?: SharedFolder;
	/** The folders and notes inside it, in the order they show. */
	items: TreeItem[];
}

export type TreeItem = TreeFolder | TreeNote;

export const isFolder = (item: TreeItem): item is TreeFolder => 'items' in item;

export function noteName(path: string): string {
	return (path.split('/').pop() ?? path).replace(/\.md$/i, '');
}

export function folderOf(path: string): string {
	const i = path.lastIndexOf('/');
	return i === -1 ? '' : path.slice(0, i);
}

/**
 * Builds the folder tree from folder rows and note paths. The root has path ''. The root Skills
 * folder is always there, with the built-in skills named in `builtIn` among its notes. Every
 * level is one list, in the person's order.
 */
export function buildTree(
	folders: { path: string; isPrivate: boolean; shared?: SharedFolder | null }[],
	notes: { path: string; time?: number }[],
	builtIn: string[] = [],
	{ order = 'name', folderPosition = 'first' }: Partial<TreeOrder> = {}
): TreeFolder {
	const root: TreeFolder = { path: '', name: '', isPrivate: false, items: [] };
	const byPath = new Map<string, TreeFolder>([['', root]]);
	const rows = new Map(folders.map((f) => [f.path, f]));

	const ensure = (path: string): TreeFolder => {
		const existing = byPath.get(path);
		if (existing) return existing;
		const parent = ensure(folderOf(path));
		const row = rows.get(path);
		const node: TreeFolder = {
			path,
			name: folderName(path),
			isPrivate: row?.isPrivate ?? false,
			...(row?.shared?.root === path && { shared: row.shared }),
			items: []
		};
		parent.items.push(node);
		byPath.set(path, node);
		return node;
	};

	for (const f of folders) ensure(f.path);
	for (const { path, time } of notes)
		ensure(folderOf(path)).items.push({
			path,
			name: noteName(path),
			...(order !== 'name' && time !== undefined && { time })
		});
	const skills = ensure(SKILLS_FOLDER);
	for (const name of builtIn)
		skills.items.push({ path: `${SKILLS_FOLDER}/${name}.md`, name, builtIn: true });

	const compare = compareItems({ order, folderPosition });
	// The folders inside first: a folder's time comes from theirs.
	const sort = (node: TreeFolder) => {
		for (const item of node.items) {
			if (isFolder(item)) sort(item);
			if (item.time !== undefined) node.time = Math.max(item.time, node.time ?? item.time);
		}
		node.items.sort(compare);
	};
	sort(root);
	return root;
}
