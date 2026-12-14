/**
 * A person's whole workspace: their own notebook plus the folders shared with them, each with the
 * path that the caller reads (`mountPath`): `@Name/…` for an assistant, the one at its place on the
 * site. Same API as the notes service; paths of shared notes are translated to and from the
 * owner's notebook here, and nowhere else. This module calls the
 * notes service in a mount only through `actInMount`, which does the same for the errors.
 */
import {
	canBeMounted,
	isFixedMountPath,
	isFreeOldPath,
	mountAt,
	mountsWithin
} from '#lib/notes/mount-path.ts';
import {
	actInMount,
	currentPath,
	mountPath,
	mountsForScope,
	namesMount,
	ownerPathIn,
	resolveMount,
	type Mount
} from '#lib/server/sharing/sharing.ts';
import type { FolderMoveWarnings } from '#lib/notes/folder-move.ts';
import type { ScopeChoice } from '#lib/notes/shared-folder.ts';
import { NoteError, isWithin, normalizeFolderPath, parentFolder, type Scope } from './scope';
import * as service from './service';

export type {
	EditInput,
	FolderRenameResult,
	FolderSummary,
	ListFilters,
	NoteSummary,
	NoteWithContent,
	ReadResult,
	SearchHit,
	WriteResult
} from './service';
export { applyEdit } from './service';

/*
 * Skills and playbooks in a shared folder steer the owner's assistants, so only the owner
 * changes them; team skills and playbooks reach every member without acceptance, so only team
 * admins change them. The notes service enforces this on the normalised path
 * (`Scope.skillsLocked`, `isLockedPath`), for writes and for the links a move rewrites.
 */

async function inMount<T>(
	scope: Scope,
	path: string,
	own: () => Promise<T>,
	shared: (target: { mount: Mount; ownerPath: string; scope: Scope }) => Promise<T>,
	reads?: PageReads
): Promise<T> {
	const target = await resolveMount(scope, path, reads?.mounts);
	if (!target) return own();
	return actInMount(scope, target.mount, (inside) => shared({ ...target, scope: inside }));
}

/** The promise kept under `key`, made by `make` on the first call; a rejected one is dropped. */
function once<K, V>(cache: Map<K, Promise<V>>, key: K, make: () => Promise<V>): Promise<V> {
	let value = cache.get(key);
	if (!value) {
		const made = make();
		value = made;
		cache.set(key, made);
		made.catch(() => {
			if (cache.get(key) === made) cache.delete(key);
		});
	}
	return value;
}

/**
 * What one page reads once for the many notes it reads and resolves: each notebook's folder
 * flags and each scope's mounts. Every read still checks its own scope against them. Only for
 * reads that no write comes between.
 */
export class PageReads implements service.FlagSource {
	readonly #flags = new Map<string, Promise<service.FolderFlags>>();
	readonly #mounts = new Map<Scope, Promise<Mount[]>>();

	folderFlags = (userId: string): Promise<service.FolderFlags> => {
		return once(this.#flags, userId, () => service.folderFlags(userId));
	};

	mounts = (scope: Scope): Promise<Mount[]> =>
		once(this.#mounts, scope, () => mountsForScope(scope));
}

/** The mount a path leads to for this scope, or null for a path of the person's own notebook. */
export async function mountOf(
	scope: Scope,
	path: string,
	reads?: PageReads
): Promise<Mount | null> {
	return (await resolveMount(scope, path, reads?.mounts))?.mount ?? null;
}

export async function readNote(
	scope: Scope,
	path: string,
	opts: { section?: string; outline?: boolean; pageMeta?: boolean; reads?: PageReads } = {}
): Promise<service.ReadResult> {
	const { reads, ...read } = opts;
	const serviceOpts = { ...read, flags: reads };
	const own = () => service.readNote(scope, path, serviceOpts);
	// No note of one's own has a path in a shared folder, so one that is there needs no look at the
	// mounts. Any other answer waits for them.
	let missed: NoteError | undefined;
	if (!isFixedMountPath(path)) {
		try {
			return await own();
		} catch (err) {
			if (!(err instanceof NoteError && ['not_found', 'invalid_path'].includes(err.code)))
				throw err;
			missed = err;
		}
	}
	return inMount(
		scope,
		path,
		() => (missed ? Promise.reject(missed) : own()),
		async (t) => {
			const r = await service.readNote(t.scope, t.ownerPath, serviceOpts);
			return { ...r, path: mountPath(scope, t.mount, r.path) };
		},
		reads
	);
}

/** `own` says that the note is in the caller's own notebook, and not in a mount. */
export async function writeNote(
	scope: Scope,
	path: string,
	content: string,
	opts: { expectedVersion?: number } & service.Shown & service.ShownParent = {}
): Promise<service.WriteResult & { own: boolean }> {
	return inMount<service.WriteResult & { own: boolean }>(
		scope,
		path,
		async () => ({ ...(await service.writeNote(scope, path, content, opts)), own: true }),
		async (t) => {
			const r = await service.writeNote(t.scope, t.ownerPath, content, opts);
			return { ...r, path: mountPath(scope, t.mount, r.path), own: false };
		}
	);
}

export async function editNote(
	scope: Scope,
	path: string,
	input: service.EditInput
): Promise<service.WriteResult> {
	return inMount(
		scope,
		path,
		() => service.editNote(scope, path, input),
		async (t) => {
			const r = await service.editNote(t.scope, t.ownerPath, input);
			return { ...r, path: mountPath(scope, t.mount, r.path) };
		}
	);
}

export async function deleteNote(
	scope: Scope,
	path: string,
	shown: service.Shown = {}
): Promise<{ path: string }> {
	return inMount(
		scope,
		path,
		() => service.deleteNote(scope, path, shown),
		async (t) => {
			const r = await service.deleteNote(t.scope, t.ownerPath, shown);
			return { path: mountPath(scope, t.mount, r.path) };
		}
	);
}

export async function moveNote(
	scope: Scope,
	from: string,
	to: string,
	shown: service.Shown = {}
): Promise<service.MoveResult> {
	const pair = await samePlace(scope, from, to);
	if (!pair) return service.moveNote(scope, from, to, shown);
	const { source, target } = pair;
	const r = await actInMount(scope, source.mount, (inside) =>
		service.moveNote(inside, source.ownerPath, target.ownerPath, shown)
	);
	return {
		...r,
		from: mountPath(scope, source.mount, r.from),
		to: mountPath(scope, source.mount, r.to),
		updatedLinks: r.updatedLinks.map((p) => mountPath(scope, source.mount, p))
	};
}

type Resolved = NonNullable<Awaited<ReturnType<typeof resolveMount>>>;

/** Both paths in the own notebook (null), or both in the same mount; anything else is refused. */
async function samePlace(
	scope: Scope,
	from: string,
	to: string
): Promise<{ source: Resolved; target: Resolved } | null> {
	const source = await resolveMount(scope, from);
	const target = await resolveMount(scope, to);
	if (!source && !target) return null;
	if (!source || !target || source.mount.shareId !== target.mount.shareId) {
		throw new NoteError(
			'invalid_request',
			'A note can only move inside the same notebook or the same shared folder',
			'across'
		);
	}
	return { source, target };
}

/** The root of a mount belongs to its owner (or is the team space): it is never renamed or deleted from inside. */
function assertNotMountRoot(t: Resolved): void {
	if (t.ownerPath === t.mount.folderPath) {
		throw new NoteError(
			'forbidden',
			'A shared folder or a team space cannot be renamed or deleted from inside it',
			'mount_root'
		);
	}
}

/** Whose recycle bin a deleted note of this path goes to: the person's, a share owner's or the team's. */
export async function binOf(scope: Scope, path: string): Promise<'own' | 'share' | 'team'> {
	return (await resolveMount(scope, path))?.mount.kind ?? 'own';
}

export async function canChangeNote(
	scope: Scope,
	path: string,
	reads?: PageReads
): Promise<boolean> {
	return inMount(
		scope,
		path,
		() => service.canChangeNote(scope, path, reads),
		(t) => service.canChangeNote(t.scope, t.ownerPath, reads),
		reads
	);
}

export async function createFolder(
	scope: Scope,
	path: string,
	shown: service.ShownParent = {}
): Promise<{ path: string }> {
	return inMount(
		scope,
		path,
		() => service.createFolder(scope, path, shown),
		async (t) => {
			const r = await service.createFolder(t.scope, t.ownerPath, shown);
			return { path: mountPath(scope, t.mount, r.path) };
		}
	);
}

export async function renameFolder(
	scope: Scope,
	from: string,
	to: string,
	shown: service.Shown = {}
): Promise<service.FolderRenameResult> {
	const pair = await samePlace(scope, from, to);
	if (!pair) return service.renameFolder(scope, from, to, shown);
	const { source, target } = pair;
	assertNotMountRoot(source);
	assertNotMountRoot(target);
	const r = await actInMount(scope, source.mount, (inside) =>
		service.renameFolder(inside, source.ownerPath, target.ownerPath, shown)
	);
	return {
		...r,
		from: mountPath(scope, source.mount, r.from),
		to: mountPath(scope, source.mount, r.to),
		updatedLinks: r.updatedLinks.map((p) => mountPath(scope, source.mount, p))
	};
}

/**
 * What moving the folder at `from` into each of `parents` changes for others. Only one's own
 * folders get warnings: inside a mount the owner's marks and other shares stay unknown.
 */
export async function folderMoveWarnings(
	scope: Scope,
	from: string,
	parents: string[]
): Promise<Record<string, FolderMoveWarnings>> {
	if (await mountOf(scope, from)) return {};
	return service.folderMoveWarnings(scope, from, parents);
}

/**
 * Puts the shared folder at `path` in the person's own folder `parent`, or back at the default
 * place with null (`service.placeShare`). The team space has no other place. The change is of the
 * share found here, so the check of what the page showed holds for it.
 */
export async function placeSharedFolder(
	scope: Scope,
	path: string,
	parent: string | null,
	{ expectedId }: service.Shown = {}
): Promise<service.PlaceResult> {
	const target = await resolveMount(scope, await currentPath(scope, path));
	if (expectedId !== undefined && expectedId !== target?.mount.folderId) {
		throw new NoteError('not_found', (name) => `Folder not found: "${name(path)}"`);
	}
	if (!target || target.ownerPath !== target.mount.folderPath || target.mount.kind !== 'share') {
		throw new NoteError('invalid_request', 'Only a folder shared with the person can be placed');
	}
	if (parent !== null && (isFixedMountPath(parent) || (await mountOf(scope, parent)))) {
		throw new NoteError(
			'invalid_request',
			"A shared folder can only go in a folder of the person's own notebook",
			'across'
		);
	}
	return service.placeShare(scope, target.mount.shareId, parent);
}

/**
 * Moves a folder as an assistant asks for it (`move_folder`): a folder other people shared goes in
 * the person's own folder `into`, or to the default place with an empty `into`. Any other folder is
 * refused with the reason. A folder the caller cannot see answers as one that does not exist.
 */
export async function moveFolder(
	scope: Scope,
	folder: string,
	into: string
): Promise<service.PlaceResult> {
	const path = await currentPath(scope, folder);
	const target = await resolveMount(scope, path);
	const isRoot = target !== null && target.ownerPath === target.mount.folderPath;
	if (!isRoot || target.mount.kind === 'team') {
		const seen = target && mountPath(scope, target.mount, target.ownerPath);
		const wanted = seen ?? normalizeFolderPath(path);
		if (!(await listFolders(scope)).some((f) => f.path === wanted)) {
			throw new NoteError('not_found', (name) => `Folder not found: "${name(seen ?? folder)}"`);
		}
		throw new NoteError(
			'invalid_request',
			!target
				? 'This tool moves only folders other people shared with the user. The user can move their own folders on the site.'
				: isRoot
					? 'The team space always stays at the top of the notebook.'
					: 'A folder inside a shared folder or the team space stays there. This tool moves only the shared folder itself.'
		);
	}
	return placeSharedFolder(scope, path, /^[\s/\\]*$/.test(into) ? null : into);
}

export async function deleteFolder(
	scope: Scope,
	path: string,
	opts: { emptyOnly?: boolean } & service.Shown = {}
): Promise<service.FolderDeleteResult> {
	return inMount(
		scope,
		path,
		() => service.deleteFolder(scope, path, opts),
		async (t) => {
			assertNotMountRoot(t);
			const r = await service.deleteFolder(t.scope, t.ownerPath, opts);
			return {
				path: mountPath(scope, t.mount, r.path),
				deleted: r.deleted.map((p) => mountPath(scope, t.mount, p)),
				// No share of the person is in someone else's folder.
				returned: []
			};
		}
	);
}

/**
 * Where each wikilink target of the note at `notePath` leads for this reader, as the path the
 * reader opens, or null. A target resolves in the notebook its note belongs to: the reader's
 * own, or for a note of a mount the owner's notebook limited to what the reader can open there,
 * so a bare name never opens a note of another notebook. The fixed form of a mount's path names
 * one of the reader's mounts in any note (`mount-path.ts`), and a path to a placed share names it
 * in the reader's own notes. A note the reader cannot open (a private folder for an
 * agent, outside a connection's folders, outside a share or team space) counts as missing.
 */
export async function resolveLinks(
	scope: Scope,
	notePath: string,
	targets: string[],
	reads?: PageReads
): Promise<Map<string, string | null>> {
	const resolved = new Map<string, string | null>();
	const home = await resolveMount(scope, notePath, reads?.mounts);
	const mounts = targets.some(canBeMounted) ? await (reads?.mounts ?? mountsForScope)(scope) : [];
	const named = (t: string) => {
		const at = mountAt(mounts, t);
		return at !== null && !isFreeOldPath(at, t);
	};
	const mounted = targets.filter((t) => isFixedMountPath(t) || (!home && named(t)));
	const plain = targets.filter((t) => !mounted.includes(t));
	const lookUp = (s: Scope) => service.resolveLinkTargets(s, plain, undefined, reads);
	const inNotebook = await (home ? actInMount(scope, home.mount, lookUp) : lookUp(scope));
	for (const [target, path] of inNotebook) {
		resolved.set(target, path && home ? mountPath(scope, home.mount, path) : path);
	}
	// A link ignores case, so a path that opens no note of one's own can still name a placed share.
	const missed = home ? [] : plain.filter((t) => resolved.get(t) === null && canBeMounted(t));
	for (const target of [...mounted, ...missed]) {
		resolved.set(target, await mountedLink(scope, mounts, target, reads));
	}
	return resolved;
}

/** A link target that names a mount, when the reader can open a note there. */
async function mountedLink(
	scope: Scope,
	mounts: Mount[],
	target: string,
	reads?: PageReads
): Promise<string | null> {
	const at = mountAt(mounts, target) ?? mountAt(mounts, target, { anyCase: true });
	if (!at) return null;
	try {
		const ownerPath = await ownerPathIn(scope, at);
		if (ownerPath === at.mount.folderPath) return null;
		const found = await actInMount(scope, at.mount, (inside) =>
			service.resolveLinkTargets(inside, [ownerPath], undefined, reads)
		);
		const path = found.get(ownerPath);
		return path ? mountPath(scope, at.mount, path) : null;
	} catch (err) {
		if (err instanceof NoteError) return null;
		throw err;
	}
}

/** A link that opens no note now, to a note the reader can open at `path` (as the reader sees it). */
export interface MovedLink {
	target: string;
	path: string;
}

/**
 * The links of the note at `notePath` that open nothing for this reader (`resolved`, from
 * `resolveLinks`) and name an earlier path of a note, with that note's place now. Only in the
 * person's own notebook and in a team space: a note of a share has none. Without such targets
 * it reads nothing.
 */
export async function movedLinks(
	scope: Scope,
	notePath: string,
	resolved: Map<string, string | null>,
	reads: PageReads = new PageReads()
): Promise<MovedLink[]> {
	const missing = [...resolved].filter(([, path]) => path === null).map(([target]) => target);
	if (missing.length === 0) return [];
	const home = await resolveMount(scope, notePath, reads.mounts);
	if (home && home.mount.kind !== 'team') return [];
	const mounts = home || !missing.some(canBeMounted) ? [] : await reads.mounts(scope);
	const broken = missing.filter((target) => !namesMount(mounts, target));
	if (broken.length === 0) return [];
	const lookUp = (s: Scope) => service.movedLinkTargets(s, broken, undefined, reads);
	const moved = await (home ? actInMount(scope, home.mount, lookUp) : lookUp(scope));
	return moved.map((m) => ({
		target: m.target,
		path: home ? mountPath(scope, home.mount, m.to) : m.to
	}));
}

/**
 * Repairs the links to notes that moved, in this one note only (`service.repairMovedLinks`),
 * which refuses a note of a share.
 */
export async function repairMovedLinks(
	scope: Scope,
	path: string
): Promise<{ path: string; fixed: number; version: number }> {
	return inMount(
		scope,
		path,
		() => service.repairMovedLinks(scope, path),
		async (t) => {
			const r = await service.repairMovedLinks(t.scope, t.ownerPath);
			return { ...r, path: mountPath(scope, t.mount, r.path) };
		}
	);
}

/** A note's wikilinks for the reader: `resolved` are the paths they open, `unresolved` the rest. */
export interface NoteLinks {
	resolved: string[];
	/** Targets as written that lead to no note the reader can open, missing or hidden alike. */
	unresolved: string[];
}

export interface NoteMetadata extends Omit<service.NoteMetadata, 'links'> {
	links: NoteLinks;
}

/** Splits wikilink targets into the paths the reader opens and the targets that lead nowhere. */
export function splitLinks(targets: string[], resolved: Map<string, string | null>): NoteLinks {
	const paths = new Set<string>();
	const unresolved: string[] = [];
	for (const t of targets) {
		const path = resolved.get(t);
		if (path) paths.add(path);
		else unresolved.push(t);
	}
	return { resolved: [...paths], unresolved };
}

export async function getNoteMetadata(scope: Scope, path: string): Promise<NoteMetadata> {
	const meta = await inMount(
		scope,
		path,
		() => service.getNoteMetadata(scope, path),
		async (t) => {
			const r = await service.getNoteMetadata(t.scope, t.ownerPath);
			return {
				...r,
				path: mountPath(scope, t.mount, r.path),
				backlinks: r.backlinks.map((p) => mountPath(scope, t.mount, p))
			};
		}
	);
	const resolved = await resolveLinks(scope, meta.path, meta.links);
	return { ...meta, links: splitLinks(meta.links, resolved) };
}

/**
 * What a listing of `folder` covers: the person's own notebook or not, and the mounts, each with
 * the filter for its owner's notebook. A folder of one's own covers the shares placed in it.
 */
async function coveredBy(
	scope: Scope,
	folder: string | undefined
): Promise<{ own: boolean; mounts: { mount: Mount; folder: string }[] }> {
	const mounts = await mountsForScope(scope);
	const whole = (list: Mount[]) => list.map((m) => ({ mount: m, folder: m.folderPath }));
	if (!folder) return { own: true, mounts: whole(mounts) };
	const at = mountAt(mounts, folder);
	if (at) {
		const { mount, inside } = at;
		const path = inside ? `${mount.folderPath}/${inside}` : mount.folderPath;
		return { own: false, mounts: [{ mount, folder: path }] };
	}
	if (isFixedMountPath(folder)) return { own: false, mounts: [] };
	return { own: true, mounts: whole(mountsWithin(mounts, folder)) };
}

export async function listNotes(
	scope: Scope,
	filters: service.ListFilters = {}
): Promise<service.NoteSummary[]> {
	const covered = await coveredBy(scope, filters.folder);
	const own = covered.own ? await service.listNotes(scope, filters) : [];
	// A share placed in the folder has its notes a level below.
	const mounts = covered.own && filters.direct ? [] : covered.mounts;
	const shared = await Promise.all(
		mounts.map(async ({ mount, folder }) =>
			(
				await actInMount(scope, mount, (inside) =>
					service.listNotes(inside, { ...filters, folder })
				)
			).map((n) => ({ ...n, path: mountPath(scope, mount, n.path) }))
		)
	);
	const all = [...own, ...shared.flat()];
	all.sort((a, b) =>
		filters.sortBy === 'modified'
			? b.updatedAt.getTime() - a.updatedAt.getTime()
			: a.path.localeCompare(b.path)
	);
	return all.slice(0, Math.min(Math.max(filters.limit ?? 100, 1), 500));
}

/**
 * The path of every note the person can see, own or shared, for the sidebar's tree: no cap. With
 * `time`, also that time of each.
 */
export async function listNotePaths(
	scope: Scope,
	options: { time?: service.NoteTime } = {}
): Promise<service.NotePath[]> {
	const [own, shared] = await Promise.all([
		service.listNotePaths(scope, options),
		mountsForScope(scope).then((mounts) =>
			Promise.all(
				mounts.map(async (mount) =>
					(await actInMount(scope, mount, (inside) => service.listNotePaths(inside, options))).map(
						(n) => ({ ...n, path: mountPath(scope, mount, n.path) })
					)
				)
			)
		)
	]);
	return [...own, ...shared.flat()].sort((a, b) => a.path.localeCompare(b.path));
}

export interface WorkspaceFolder extends service.FolderSummary {
	/** Set on shared folders: who owns them and what the person may do. */
	shared?: {
		ownerName: string;
		access: 'read' | 'write';
		shareId: string;
		kind: 'share' | 'team';
		/** The path of the shared folder itself, above or at this one, as the caller reads it. */
		root: string;
		/** The person's own folder that holds it, when the caller sees that folder. */
		place: string | null;
		/** The person may not change the skills here (see `scopeInMount`). */
		skillsLocked: boolean;
	};
}

export async function listFolders(scope: Scope): Promise<WorkspaceFolder[]> {
	const own = await service.listFolders(scope);
	const seen = new Set(own.map((f) => f.path));
	const shared = await Promise.all(
		(await mountsForScope(scope)).map(async (m) => {
			const { folders, skillsLocked } = await actInMount(scope, m, async (inside) => ({
				folders: await service.listFolders(inside),
				skillsLocked: Boolean(inside.skillsLocked)
			}));
			return folders
				.filter((f) => isWithin(f.path, m.folderPath))
				.map((f) => ({
					...f,
					path: mountPath(scope, m, f.path),
					isProtected: f.isProtected || m.access === 'read',
					shared: {
						ownerName: m.ownerName,
						access: m.access,
						shareId: m.shareId,
						kind: m.kind,
						root: mountPath(scope, m, m.folderPath),
						place: m.place !== null && seen.has(m.place) ? m.place : null,
						skillsLocked
					}
				}));
		})
	);
	return [...own, ...shared.flat()];
}

export async function listTags(scope: Scope): Promise<{ tag: string; count: number }[]> {
	const counts = new Map<string, number>();
	const add = (rows: { tag: string; count: number }[]) =>
		rows.forEach((r) => counts.set(r.tag, (counts.get(r.tag) ?? 0) + r.count));
	add(await service.listTags(scope));
	for (const m of await mountsForScope(scope)) add(await actInMount(scope, m, service.listTags));
	return [...counts]
		.map(([tag, count]) => ({ tag, count }))
		.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export async function searchNotes(
	scope: Scope,
	query: string,
	limit = 20
): Promise<service.SearchHit[]> {
	const own = await service.searchNotes(scope, query, limit);
	const shared = await Promise.all(
		(await mountsForScope(scope)).map(async (m) =>
			(await actInMount(scope, m, (inside) => service.searchNotes(inside, query, limit))).map(
				(h) => ({ ...h, path: mountPath(scope, m, h.path) })
			)
		)
	);
	// Ranks are per query, so take results in turns: own first, then each share.
	const lists = [own, ...shared];
	const merged: service.SearchHit[] = [];
	for (let i = 0; merged.length < limit && lists.some((l) => i < l.length); i++) {
		for (const l of lists) if (i < l.length && merged.length < limit) merged.push(l[i]);
	}
	return merged;
}

/** The notes directly inside a folder, own or shared, with paths as the person sees them. */
export async function notesDirectlyIn(scope: Scope, folder: string): Promise<service.DirectNote[]> {
	const covered = await coveredBy(scope, folder);
	// A share placed in the folder has its notes a level below.
	if (covered.own) return service.notesDirectlyIn(scope, folder);
	const shared = await Promise.all(
		covered.mounts.map(async ({ mount, folder: ownerFolder }) =>
			(
				await actInMount(scope, mount, (inside) => service.notesDirectlyIn(inside, ownerFolder))
			).map((n) => ({ ...n, path: mountPath(scope, mount, n.path) }))
		)
	);
	return shared.flat();
}

export async function recentNotes(scope: Scope, limit = 10): Promise<service.NoteSummary[]> {
	return listNotes(scope, { sortBy: 'modified', limit });
}

/** The id of a note the scope can read, own or in a mount; not_found otherwise. */
export async function noteIdAt(scope: Scope, path: string): Promise<string> {
	return inMount(
		scope,
		path,
		() => service.noteIdAt(scope, path),
		(t) => service.noteIdAt(t.scope, t.ownerPath)
	);
}

/** The id and version of a note the scope can read, own or in a mount; null when it cannot read one there. */
export async function noteVersionAt(scope: Scope, path: string): Promise<service.NoteAt | null> {
	try {
		return await inMount(
			scope,
			path,
			() => service.noteVersionAt(scope, path),
			async (t) => {
				const at = await service.noteVersionAt(t.scope, t.ownerPath);
				return at && { ...at, path: mountPath(scope, t.mount, at.path) };
			}
		);
	} catch (err) {
		if (err instanceof NoteError && (err.code === 'not_found' || err.code === 'invalid_path')) {
			return null;
		}
		throw err;
	}
}

/**
 * The notes among `ids` that the scope can read now, at the path the person sees: own notes,
 * and notes of the mounts it may use (private sub-folders and the recycle bin left out).
 */
export async function notesByIds(
	scope: Scope,
	ids: string[]
): Promise<(service.NoteSummary & { id: string })[]> {
	if (ids.length === 0) return [];
	const own = await service.notesByIds(scope, ids);
	const shared = await Promise.all(
		(await mountsForScope(scope)).map(async (m) =>
			(await actInMount(scope, m, (inside) => service.notesByIds(inside, ids))).map((n) => ({
				...n,
				path: mountPath(scope, m, n.path)
			}))
		)
	);
	const seen = new Set<string>();
	return [...own, ...shared.flat()].filter((n) => !seen.has(n.id) && seen.add(n.id));
}

/**
 * Folders a connection or token can be limited to: own folders that are not private, and the root
 * of each folder shared with the person (by its owner's folder id), unless it is placed in a
 * private folder, where no assistant sees it (`hiddenShareChoices`). `recent` are
 * the notes changed last (`recentNotes`): each choice says when one of its notes last changed.
 */
export function scopeChoices(
	folders: WorkspaceFolder[],
	recent: { path: string; updatedAt: Date }[] = []
): ScopeChoice[] {
	const hidden = sharesInPrivate(folders);
	return folders
		.filter((f) => (f.shared ? f.path === f.shared.root && !hidden.has(f) : !f.isPrivate))
		.map((f) => asChoice(f, recent));
}

/**
 * The shared folders placed in a private folder. No connection sees them now, but one that was
 * given the folder itself sees it again at another place, so its edit form keeps that choice.
 */
export function hiddenShareChoices(
	folders: WorkspaceFolder[],
	recent: { path: string; updatedAt: Date }[] = []
): ScopeChoice[] {
	return [...sharesInPrivate(folders)].map((f) => asChoice(f, recent));
}

function sharesInPrivate(folders: WorkspaceFolder[]): Set<WorkspaceFolder> {
	const hidden = new Set(folders.filter((f) => !f.shared && f.isPrivate).map((f) => f.path));
	return new Set(
		folders.filter((f) => f.path === f.shared?.root && hidden.has(parentFolder(f.path)))
	);
}

function asChoice(
	{ id, path, notes, shared }: WorkspaceFolder,
	recent: { path: string; updatedAt: Date }[]
): ScopeChoice {
	return { id, path, notes, lastUsed: lastChange(recent, path), kind: shared?.kind ?? null };
}

/** When a note in the folder or its sub-folders last changed, among `notes`. */
function lastChange(notes: { path: string; updatedAt: Date }[], folder: string): Date | null {
	let last: Date | null = null;
	for (const n of notes) {
		if (n.path.startsWith(`${folder}/`) && (!last || n.updatedAt > last)) last = n.updatedAt;
	}
	return last;
}
