import { SKILLS_FOLDER } from './skills';

export interface TreeNote {
	path: string;
	name: string;
	/** A built-in skill, shown in the root Skills folder: not a note, it opens `/skills/<name>`. */
	builtIn?: boolean;
}

export interface TreeFolder {
	path: string;
	name: string;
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
 * folder is always there, with the built-in skills named in `builtIn` among its notes.
 */
export function buildTree(
	folders: { path: string; isPrivate: boolean }[],
	notes: { path: string }[],
	builtIn: string[] = []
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
	for (const n of notes)
		ensure(folderOf(n.path)).notes.push({ path: n.path, name: noteName(n.path) });
	const skills = ensure(SKILLS_FOLDER);
	for (const name of builtIn)
		skills.notes.push({ path: `${SKILLS_FOLDER}/${name}.md`, name, builtIn: true });

	const sort = (node: TreeFolder) => {
		node.folders.sort((a, b) => a.name.localeCompare(b.name));
		node.notes.sort((a, b) => a.name.localeCompare(b.name));
		node.folders.forEach(sort);
	};
	sort(root);
	return root;
}
