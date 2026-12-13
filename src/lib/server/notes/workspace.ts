/**
 * A person's whole workspace: their own notebook plus the folders shared with them,
 * which appear as `@<mount>/…`. Same API as the notes service; paths of shared notes
 * are translated to and from the owner's notebook here, and nowhere else. This module calls the
 * notes service in a mount only through `actInMount`, which does the same for the errors.
 */
import {
	actInMount,
	MOUNT_PREFIX,
	mountPath,
	mountKey,
	mountsForScope,
	resolveMount,
	splitMountPath,
	type Mount
} from '#lib/server/sharing/sharing.ts';
import type { FolderMoveWarnings } from '#lib/notes/folder-move.ts';
import { NoteError, isWithin, type Scope } from './scope';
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

export async function readNote(
	scope: Scope,
	path: string,
	opts: { section?: string; outline?: boolean; pageMeta?: boolean; reads?: PageReads } = {}
): Promise<service.ReadResult> {
	const { reads, ...read } = opts;
	const serviceOpts = { ...read, flags: reads };
	return inMount(
		scope,
		path,
		() => service.readNote(scope, path, serviceOpts),
		async (t) => {
			const r = await service.readNote(t.scope, t.ownerPath, serviceOpts);
			return { ...r, path: mountPath(t.mount, r.path) };
		},
		reads
	);
}

export async function writeNote(
	scope: Scope,
	path: string,
	content: string,
	opts: { expectedVersion?: number; expectedId?: string } = {}
): Promise<service.WriteResult> {
	return inMount(
		scope,
		path,
		() => service.writeNote(scope, path, content, opts),
		async (t) => {
			const r = await service.writeNote(t.scope, t.ownerPath, content, opts);
			return { ...r, path: mountPath(t.mount, r.path) };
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
			return { ...r, path: mountPath(t.mount, r.path) };
		}
	);
}

export async function deleteNote(scope: Scope, path: string): Promise<{ path: string }> {
	return inMount(
		scope,
		path,
		() => service.deleteNote(scope, path),
		async (t) => {
			const r = await service.deleteNote(t.scope, t.ownerPath);
			return { path: mountPath(t.mount, r.path) };
		}
	);
}

export async function moveNote(
	scope: Scope,
	from: string,
	to: string
): Promise<service.MoveResult> {
	const pair = await samePlace(scope, from, to);
	if (!pair) return service.moveNote(scope, from, to);
	const { source, target } = pair;
	const r = await actInMount(scope, source.mount, (inside) =>
		service.moveNote(inside, source.ownerPath, target.ownerPath)
	);
	return {
		...r,
		from: mountPath(source.mount, r.from),
		to: mountPath(source.mount, r.to),
		updatedLinks: r.updatedLinks.map((p) => mountPath(source.mount, p))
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

export async function canChangeNote(scope: Scope, path: string): Promise<boolean> {
	return inMount(
		scope,
		path,
		() => service.canChangeNote(scope, path),
		(t) => service.canChangeNote(t.scope, t.ownerPath)
	);
}

export async function createFolder(scope: Scope, path: string): Promise<{ path: string }> {
	return inMount(
		scope,
		path,
		() => service.createFolder(scope, path),
		async (t) => {
			const r = await service.createFolder(t.scope, t.ownerPath);
			return { path: mountPath(t.mount, r.path) };
		}
	);
}

export async function renameFolder(
	scope: Scope,
	from: string,
	to: string
): Promise<service.FolderRenameResult> {
	const pair = await samePlace(scope, from, to);
	if (!pair) return service.renameFolder(scope, from, to);
	const { source, target } = pair;
	assertNotMountRoot(source);
	assertNotMountRoot(target);
	const r = await actInMount(scope, source.mount, (inside) =>
		service.renameFolder(inside, source.ownerPath, target.ownerPath)
	);
	return {
		...r,
		from: mountPath(source.mount, r.from),
		to: mountPath(source.mount, r.to),
		updatedLinks: r.updatedLinks.map((p) => mountPath(source.mount, p))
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
	if (isSharedPath(from)) return {};
	return service.folderMoveWarnings(scope, from, parents);
}

export async function deleteFolder(
	scope: Scope,
	path: string,
	opts: { emptyOnly?: boolean } = {}
): Promise<{ path: string; deleted: string[] }> {
	return inMount(
		scope,
		path,
		() => service.deleteFolder(scope, path, opts),
		async (t) => {
			assertNotMountRoot(t);
			const r = await service.deleteFolder(t.scope, t.ownerPath, opts);
			return {
				path: mountPath(t.mount, r.path),
				deleted: r.deleted.map((p) => mountPath(t.mount, p))
			};
		}
	);
}

/**
 * Where each wikilink target of the note at `notePath` leads for this reader, as the path the
 * reader opens, or null. A target resolves in the notebook its note belongs to: the reader's
 * own, or for a note under `@mount/` the owner's notebook limited to what the reader can open
 * there, so a bare name never opens a note of another notebook. A target that starts with `@`
 * names one of the reader's mounts. A note the reader cannot open (a private folder for an
 * agent, outside a connection's folders, outside a share or team space) counts as missing.
 */
export async function resolveLinks(
	scope: Scope,
	notePath: string,
	targets: string[],
	reads?: PageReads
): Promise<Map<string, string | null>> {
	const resolved = new Map<string, string | null>();
	const mounted = targets.filter((t) => isSharedPath(t));
	const plain = targets.filter((t) => !isSharedPath(t));
	const home = await resolveMount(scope, notePath, reads?.mounts);
	const lookUp = (s: Scope) => service.resolveLinkTargets(s, plain, undefined, reads);
	const inNotebook = await (home ? actInMount(scope, home.mount, lookUp) : lookUp(scope));
	for (const [target, path] of inNotebook) {
		resolved.set(target, path && home ? mountPath(home.mount, path) : path);
	}
	for (const target of mounted) resolved.set(target, await mountedLink(scope, target, reads));
	return resolved;
}

/** An `@mount/path` link target, when the reader can open a note there. */
async function mountedLink(
	scope: Scope,
	target: string,
	reads?: PageReads
): Promise<string | null> {
	try {
		const t = await resolveMount(scope, target, reads?.mounts);
		if (!t || t.ownerPath === t.mount.folderPath) return null;
		const found = await actInMount(scope, t.mount, (inside) =>
			service.resolveLinkTargets(inside, [t.ownerPath], undefined, reads)
		);
		const path = found.get(t.ownerPath);
		return path ? mountPath(t.mount, path) : null;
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
	resolved: Map<string, string | null>
): Promise<MovedLink[]> {
	const broken = [...resolved]
		.filter(([target, path]) => path === null && !isSharedPath(target))
		.map(([target]) => target);
	if (broken.length === 0) return [];
	const home = await resolveMount(scope, notePath);
	if (home && home.mount.kind !== 'team') return [];
	const lookUp = (s: Scope) => service.movedLinkTargets(s, broken);
	const moved = await (home ? actInMount(scope, home.mount, lookUp) : lookUp(scope));
	return moved.map((m) => ({
		target: m.target,
		path: home ? mountPath(home.mount, m.to) : m.to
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
			return { ...r, path: mountPath(t.mount, r.path) };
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
				path: mountPath(t.mount, r.path),
				backlinks: r.backlinks.map((p) => mountPath(t.mount, p))
			};
		}
	);
	const resolved = await resolveLinks(scope, meta.path, meta.links);
	return { ...meta, links: splitLinks(meta.links, resolved) };
}

/** Mounts a listing may cover, and the folder filter translated into each owner's notebook. */
async function mountsFor(
	scope: Scope,
	folder: string | undefined
): Promise<{ mount: Mount; folder: string }[]> {
	const parts = folder ? splitMountPath(folder) : null;
	if (folder && !parts) return [];
	const mounts = await mountsForScope(scope);
	if (!parts) return mounts.map((m) => ({ mount: m, folder: m.folderPath }));
	const m = mounts.find((x) => mountKey(x.mount) === mountKey(parts.mount));
	if (!m) return [];
	return [{ mount: m, folder: parts.rest ? `${m.folderPath}/${parts.rest}` : m.folderPath }];
}

export async function listNotes(
	scope: Scope,
	filters: service.ListFilters = {}
): Promise<service.NoteSummary[]> {
	const own =
		filters.folder && splitMountPath(filters.folder) ? [] : await service.listNotes(scope, filters);
	const shared = await Promise.all(
		(await mountsFor(scope, filters.folder)).map(async ({ mount, folder }) =>
			(
				await actInMount(scope, mount, (inside) =>
					service.listNotes(inside, { ...filters, folder })
				)
			).map((n) => ({ ...n, path: mountPath(mount, n.path) }))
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
 * `updatedAt`, also when each last changed.
 */
export async function listNotePaths(
	scope: Scope,
	options: { updatedAt?: boolean } = {}
): Promise<service.NotePath[]> {
	const [own, shared] = await Promise.all([
		service.listNotePaths(scope, options),
		mountsForScope(scope).then((mounts) =>
			Promise.all(
				mounts.map(async (mount) =>
					(await actInMount(scope, mount, (inside) => service.listNotePaths(inside, options))).map(
						(n) => ({ ...n, path: mountPath(mount, n.path) })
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
		/** The person may not change the skills here (see `scopeInMount`). */
		skillsLocked: boolean;
	};
}

export async function listFolders(scope: Scope): Promise<WorkspaceFolder[]> {
	const own = await service.listFolders(scope);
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
					path: mountPath(m, f.path),
					isProtected: f.isProtected || m.access === 'read',
					shared: {
						ownerName: m.ownerName,
						access: m.access,
						shareId: m.shareId,
						kind: m.kind,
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
				(h) => ({ ...h, path: mountPath(m, h.path) })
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

export async function notesWithContent(
	scope: Scope,
	filter: { folder?: string; folderNamed?: string; limit?: number } = {}
): Promise<service.NoteWithContent[]> {
	const own =
		filter.folder && splitMountPath(filter.folder)
			? []
			: await service.notesWithContent(scope, filter);
	const shared = await Promise.all(
		(await mountsFor(scope, filter.folder)).map(async ({ mount, folder }) =>
			(
				await actInMount(scope, mount, (inside) =>
					service.notesWithContent(inside, { ...filter, folder })
				)
			).map((n) => ({ ...n, path: mountPath(mount, n.path) }))
		)
	);
	return [...own, ...shared.flat()]
		.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
		.slice(0, filter.limit ?? 200);
}

/** The notes directly inside a folder, own or shared, with paths as the person sees them. */
export async function notesDirectlyIn(scope: Scope, folder: string): Promise<{ path: string }[]> {
	if (!splitMountPath(folder)) return service.notesDirectlyIn(scope, folder);
	const shared = await Promise.all(
		(await mountsFor(scope, folder)).map(async ({ mount, folder: ownerFolder }) =>
			(
				await actInMount(scope, mount, (inside) => service.notesDirectlyIn(inside, ownerFolder))
			).map((n) => ({ ...n, path: mountPath(mount, n.path) }))
		)
	);
	return shared.flat();
}

/** True for paths inside a folder shared by someone else. */
export function isSharedPath(path: string): boolean {
	return path.trim().startsWith(MOUNT_PREFIX);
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
			(t) => service.noteVersionAt(t.scope, t.ownerPath)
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
				path: mountPath(m, n.path)
			}))
		)
	);
	const seen = new Set<string>();
	return [...own, ...shared.flat()].filter((n) => !seen.has(n.id) && seen.add(n.id));
}

/**
 * Folders a connection or token can be limited to: own folders that are not private,
 * and the root of each folder shared with the person (by its owner's folder id). `recent` are
 * the notes changed last (`recentNotes`): each choice says when one of its notes last changed.
 */
export function scopeChoices(
	folders: WorkspaceFolder[],
	recent: { path: string; updatedAt: Date }[] = []
): { id: string; path: string; notes: number; lastUsed: Date | null }[] {
	return folders
		.filter((f) => (f.shared ? !f.path.includes('/') : !f.isPrivate))
		.map(({ id, path, notes }) => ({ id, path, notes, lastUsed: lastChange(recent, path) }));
}

/** When a note in the folder or its sub-folders last changed, among `notes`. */
function lastChange(notes: { path: string; updatedAt: Date }[], folder: string): Date | null {
	let last: Date | null = null;
	for (const n of notes) {
		if (n.path.startsWith(`${folder}/`) && (!last || n.updatedAt > last)) last = n.updatedAt;
	}
	return last;
}
