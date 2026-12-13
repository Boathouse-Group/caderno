import { byLastChange, byName, type NoteOrder } from './order';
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
	folders: TreeFolder[];
	notes: TreeNote[];
}

export function noteName(path: string): string {
	return (path.split('/').pop() ?? path).replace(/\.md$/i, '');
}

export function folderOf(path: string): string {
	const i = path.lastIndexOf('/');
	return i === -1 ? '' : path.slice(0, i);
}

/**
 * Builds the folder tree from folder rows and note paths. The root has path ''. The root Skills
 * folder is always there, with the built-in skills named in `builtIn` among its notes. Folders
 * come before notes at every level, both in `order`.
 */
export function buildTree(
	folders: { path: string; isPrivate: boolean }[],
	notes: { path: string; changed?: number }[],
	builtIn: string[] = [],
	order: NoteOrder = 'name'
): TreeFolder {
	const root: TreeFolder = { path: '', name: '', isPrivate: false, folders: [], notes: [] };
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
			folders: [],
			notes: []
		};
		parent.folders.push(node);
		byPath.set(path, node);
		return node;
	};

	for (const f of folders) ensure(f.path);
	for (const { path, changed } of notes)
		ensure(folderOf(path)).notes.push({
			path,
			name: noteName(path),
			...(order === 'changed' && changed !== undefined && { changed })
		});
	const skills = ensure(SKILLS_FOLDER);
	for (const name of builtIn)
		skills.notes.push({ path: `${SKILLS_FOLDER}/${name}.md`, name, builtIn: true });

	const compare = order === 'changed' ? byLastChange : byName;
	// The folders inside first: a folder's time comes from theirs.
	const sort = (node: TreeFolder) => {
		node.folders.forEach(sort);
		node.folders.sort(compare);
		node.notes.sort(compare);
		if (order !== 'changed') return;
		const newest = [node.folders[0]?.changed, node.notes[0]?.changed].filter(
			(time) => time !== undefined
		);
		if (newest.length > 0) node.changed = Math.max(...newest);
	};
	sort(root);
	return root;
}
