import { compareItems, type TreeOrder } from './order';
import { SKILLS_FOLDER } from './skills';

export interface TreeNote {
	path: string;
	name: string;
	/** When it last changed, in milliseconds, only in the order by last change. */
	changed?: number;
	/** A built-in skill, shown in the root Skills folder: not a note, it opens `/skills/<name>`. */
	builtIn?: boolean;
}

export interface TreeFolder {
	path: string;
	name: string;
	/** The newest change of any note inside it, at any depth, only in the order by last change. */
	changed?: number;
	isPrivate: boolean;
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
	folders: { path: string; isPrivate: boolean }[],
	notes: { path: string; changed?: number }[],
	builtIn: string[] = [],
	{ order = 'name', folderPosition = 'first' }: Partial<TreeOrder> = {}
): TreeFolder {
	const root: TreeFolder = { path: '', name: '', isPrivate: false, items: [] };
	const byPath = new Map<string, TreeFolder>([['', root]]);
	const flags = new Map(folders.map((f) => [f.path, f.isPrivate]));

	const ensure = (path: string): TreeFolder => {
		const existing = byPath.get(path);
		if (existing) return existing;
		const parent = ensure(folderOf(path));
		const node: TreeFolder = {
			path,
			name: path.slice(path.lastIndexOf('/') + 1),
			isPrivate: flags.get(path) ?? false,
			items: []
		};
		parent.items.push(node);
		byPath.set(path, node);
		return node;
	};

	for (const f of folders) ensure(f.path);
	for (const { path, changed } of notes)
		ensure(folderOf(path)).items.push({
			path,
			name: noteName(path),
			...(order === 'changed' && changed !== undefined && { changed })
		});
	const skills = ensure(SKILLS_FOLDER);
	for (const name of builtIn)
		skills.items.push({ path: `${SKILLS_FOLDER}/${name}.md`, name, builtIn: true });

	const compare = compareItems({ order, folderPosition });
	// The folders inside first: a folder's time comes from theirs.
	const sort = (node: TreeFolder) => {
		for (const item of node.items) {
			if (isFolder(item)) sort(item);
			if (item.changed !== undefined)
				node.changed = Math.max(item.changed, node.changed ?? item.changed);
		}
		node.items.sort(compare);
	};
	sort(root);
	return root;
}
