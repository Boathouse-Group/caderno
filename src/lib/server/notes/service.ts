import {
	and,
	asc,
	desc,
	eq,
	gt,
	inArray,
	isNotNull,
	isNull,
	ne,
	or,
	sql,
	type AnyColumn,
	type SQL
} from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	assertCanCreateNote,
	assertCanStore,
	fitsStorage,
	LimitError,
	recordRefusedCreate,
	storageUse
} from '#lib/server/plans/plans.ts';
import { afterNoteCreated } from '#lib/server/emails/engine.ts';
import { logger } from '#lib/server/logger.ts';
import { folder, note, noteVersion, share } from '#lib/server/db/schema.ts';
import { searchText, withoutSearchMarks } from '#lib/server/db/search-text.ts';
import { isLockedPath, isPlaybookPath } from '#lib/server/skills/constants.ts';
import { MAX_NOTE_BYTES, MAX_NOTE_KB } from '#lib/notes/limits.ts';
import {
	excerptLine,
	excerptParts,
	MATCH_END,
	MATCH_START,
	plainText,
	type ExcerptPart
} from '#lib/markdown/plain.ts';
import { lockOwnerShares } from '#lib/server/sharing/lock.ts';
import { recordTeamNoteChange } from '#lib/server/teams/audit.ts';
import {
	analyzeNote,
	linkKey,
	linkResolver,
	noteDescription,
	noteNameFromPath,
	sliceLines,
	spliceLines,
	splitFrontmatter,
	WIKILINK,
	type Heading
} from '#lib/markdown/extract.ts';
import {
	findSection,
	SectionError,
	sectionOutline,
	type OutlineEntry
} from '#lib/markdown/sections.ts';
import type { FolderMoveWarnings } from '#lib/notes/folder-move.ts';
import {
	MAX_PATH_LENGTH,
	NoteError,
	ancestorFolders,
	isWithin,
	normalizeFolderPath,
	normalizeNotePath,
	parentFolder,
	siteScope,
	type Scope
} from './scope';

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type NoteRow = typeof note.$inferSelect;

interface FolderFlags {
	privatePaths: string[];
	protectedPaths: string[];
}

async function folderFlags(userId: string, q: Tx | typeof db = db): Promise<FolderFlags> {
	const rows = await q
		.select({ path: folder.path, isPrivate: folder.isPrivate, isProtected: folder.isProtected })
		.from(folder)
		.where(and(eq(folder.ownerId, userId), or(folder.isPrivate, folder.isProtected)));
	return {
		privatePaths: rows.filter((r) => r.isPrivate).map((r) => r.path),
		protectedPaths: rows.filter((r) => r.isProtected).map((r) => r.path)
	};
}

/** Notes whose wikilinks include any of `targets`, ignoring case like the link resolver does. */
function linksAny(targets: string[]): SQL {
	const wanted = sql.join(
		targets.map((t) => sql`${t.toLowerCase()}`),
		sql`, `
	);
	return sql`exists (select 1 from unnest(${note.links}) as l(target) where lower(l.target) in (${wanted}))`;
}

/**
 * The part of the path the caller may know: the whole path, or for a recipient of a
 * shared folder only what lies below it (the owner's folders above stay unknown).
 */
function shownPath(scope: Scope): SQL {
	return scope.pathBase
		? sql`substr(${note.path}, ${scope.pathBase.length + 2})`
		: sql`${note.path}`;
}

function startsWith(prefix: string, path: SQL | AnyColumn = note.path): SQL {
	return sql`starts_with(${path}, ${prefix})`;
}

/** The paths a scope can open, by place alone: inside its folders, outside the private ones it cannot see. */
function pathWhere(scope: Scope, flags: FolderFlags, path: SQL | AnyColumn): SQL[] {
	const conds: SQL[] = [];
	if (scope.agent) {
		for (const p of flags.privatePaths) conds.push(sql`not ${startsWith(`${p}/`, path)}`);
	}
	if (scope.folderPaths) {
		const within = scope.folderPaths.map((p) => startsWith(`${p}/`, path));
		conds.push(within.length ? or(...within)! : sql`false`);
	}
	return conds;
}

/**
 * `pathWhere` for SQL written elsewhere (the notebook view's stamp): for each scope, the filter
 * on a path expression. One query reads the private folders of every owner whose scope hides
 * them, and none when no scope does.
 */
export async function placeFilters(scopes: Scope[]): Promise<((path: SQL) => SQL[])[]> {
	const owners = [...new Set(scopes.filter((s) => s.agent).map((s) => s.userId))];
	const rows = owners.length
		? await db
				.select({ ownerId: folder.ownerId, path: folder.path })
				.from(folder)
				.where(and(inArray(folder.ownerId, owners), folder.isPrivate))
		: [];
	return scopes.map((scope) => {
		const flags: FolderFlags = {
			privatePaths: rows.filter((r) => r.ownerId === scope.userId).map((r) => r.path),
			protectedPaths: []
		};
		return (path) => pathWhere(scope, flags, path);
	});
}

/** SQL filter for the live notes a scope can see. */
function visibleWhere(scope: Scope, flags: FolderFlags): SQL {
	return and(
		eq(note.ownerId, scope.userId),
		isNull(note.deletedAt),
		...pathWhere(scope, flags, note.path)
	)!;
}

/**
 * Paths that a wikilink key (`linkKey`) names, the way `linkResolver` matches: the path
 * without `.md`, or for a key without `/` the note name. Plain comparisons, no expression per row.
 */
function linkKeysWhere(path: SQL | AnyColumn, keys: string[]): SQL {
	const files = keys.map((k) => sql`${`${k}.md`}`);
	const names = keys.filter((k) => !k.includes('/')).map((k) => sql`${`%/${escapeLike(k)}.md`}`);
	const byPath = sql`lower(${path}) in (${sql.join(files, sql`, `)})`;
	return names.length
		? or(byPath, sql`lower(${path}) like any (array[${sql.join(names, sql`, `)}])`)!
		: byPath;
}

function canSeePath(scope: Scope, flags: FolderFlags, path: string): boolean {
	if (scope.agent && flags.privatePaths.some((p) => isWithin(path, p))) return false;
	if (scope.folderPaths && !scope.folderPaths.some((p) => path.startsWith(`${p}/`))) return false;
	return true;
}

function canSeeFolder(scope: Scope, flags: FolderFlags, path: string): boolean {
	if (scope.agent && flags.privatePaths.some((p) => isWithin(path, p))) return false;
	if (scope.folderPaths) {
		// A folder is visible when it is inside an allowed folder, or is an ancestor of one.
		return scope.folderPaths.some((p) => isWithin(path, p) || p.startsWith(`${path}/`));
	}
	return true;
}

function assertWritable(
	scope: Scope,
	flags: FolderFlags,
	path: string,
	row?: Pick<NoteRow, 'isProtected'>
): void {
	if (!scope.canWrite)
		throw new NoteError('read_only', 'This connection can only read notes', 'access');
	if (scope.skillsLocked && isLockedPath(path)) {
		throw scope.skillsLocked === 'team'
			? new NoteError(
					'read_only',
					'Only team admins can change the team skills and playbooks',
					'skills_team'
				)
			: new NoteError(
					'read_only',
					'Only the owner of a shared folder can change its skills and its playbook',
					'skills_share'
				);
	}
	if (!scope.agent) return;
	if (row?.isProtected)
		throw new NoteError(
			'read_only',
			`"${path}" is protected: agents can read it but not change it`,
			'protected'
		);
	if (flags.protectedPaths.some((p) => isWithin(path, p))) {
		throw new NoteError(
			'read_only',
			`"${path}" is in a protected folder: agents can read it but not change it`,
			'protected'
		);
	}
}

/** A folder is changed under the same rules as a note written inside it. */
function folderProbe(path: string): string {
	return `${path}/_.md`;
}

function isWritable(
	scope: Scope,
	flags: FolderFlags,
	row: Pick<NoteRow, 'path' | 'isProtected'>
): boolean {
	try {
		assertWritable(scope, flags, row.path, row);
		return true;
	} catch {
		return false;
	}
}

function notFound(path: string): NoteError {
	return new NoteError('not_found', `Note not found: "${path}"`);
}

async function loadVisible(
	scope: Scope,
	flags: FolderFlags,
	path: string,
	q: Tx | typeof db = db,
	lock = false
) {
	if (!canSeePath(scope, flags, path)) throw notFound(path);
	const query = q
		.select()
		.from(note)
		.where(and(eq(note.ownerId, scope.userId), eq(note.path, path), isNull(note.deletedAt)))
		.limit(1);
	const [row] = lock ? await query.for('update') : await query;
	if (!row) throw notFound(path);
	return row;
}

function derived(content: string, path: string) {
	const a = analyzeNote(content, path);
	return {
		frontmatter: a.frontmatter,
		tags: a.tags,
		links: [...new Set(a.links.map((l) => l.target))]
	};
}

export async function ensureFolders(tx: Tx, userId: string, ...notePaths: string[]): Promise<void> {
	const paths = [...new Set(notePaths.flatMap(ancestorFolders))];
	if (paths.length === 0) return;
	await tx
		.insert(folder)
		.values(paths.map((path) => ({ ownerId: userId, path })))
		.onConflictDoNothing();
}

type VersionKind = 'create' | 'update' | 'move' | 'delete' | 'restore';
type VersionedRow = Pick<NoteRow, 'id' | 'version' | 'path' | 'content'>;

export async function recordVersion(
	tx: Tx,
	scope: Scope,
	row: VersionedRow,
	kind: VersionKind,
	previousPath?: string
): Promise<void> {
	await recordVersions(tx, scope, [row], kind, previousPath);
}

/** One version per row, in one statement. */
async function recordVersions(
	tx: Tx,
	scope: Scope,
	rows: VersionedRow[],
	kind: VersionKind,
	previousPath?: string
): Promise<void> {
	if (rows.length === 0) return;
	await tx.insert(noteVersion).values(
		rows.map((row) => ({
			noteId: row.id,
			version: row.version,
			kind,
			path: row.path,
			content: row.content,
			actorUserId: scope.actorId ?? scope.userId,
			connectionId: scope.connectionId
		}))
	);
	for (const row of rows) await recordTeamNoteChange(tx, scope, row.path, kind, previousPath);
}

/** A save from an edit form of another note at this path (`expectedId`) is a conflict too. */
function checkVersion(row: NoteRow, expected: number | undefined, expectedId?: string): void {
	if (expectedId !== undefined && expectedId !== row.id) {
		throw new NoteError(
			'conflict',
			`"${row.path}" is another note now. Read it again before editing.`
		);
	}
	if (expected !== undefined && expected !== row.version) {
		throw new NoteError(
			'conflict',
			`"${row.path}" changed since version ${expected} (now version ${row.version}). Read it again before editing.`
		);
	}
}

/** Refuses content above the note cap, on every path that stores a note's text. */
export function assertNoteSize(content: string): void {
	const bytes = Buffer.byteLength(content, 'utf8');
	if (bytes > MAX_NOTE_BYTES) {
		throw new NoteError(
			'too_large',
			`A note can hold at most ${MAX_NOTE_KB} KB of text; this one would have ${Math.ceil(bytes / 1024)} KB. Split it into several notes.`
		);
	}
}

function isUniqueViolation(err: unknown): boolean {
	const cause = (err as { cause?: { code?: string } })?.cause;
	return (err as { code?: string })?.code === '23505' || cause?.code === '23505';
}

export async function updateContent(
	tx: Tx,
	scope: Scope,
	row: NoteRow,
	content: string,
	kind: 'update' | 'restore' = 'update'
): Promise<NoteRow> {
	assertNoteSize(content);
	// Only a change that makes the note longer can meet the storage cap.
	const added = Buffer.byteLength(content, 'utf8') - Buffer.byteLength(row.content, 'utf8');
	await assertCanStore(row.ownerId, added, tx);
	const [updated] = await tx
		.update(note)
		.set({
			content,
			...derived(content, row.path),
			version: row.version + 1,
			updatedAt: new Date()
		})
		.where(eq(note.id, row.id))
		.returning();
	await recordVersion(tx, scope, updated, kind);
	return updated;
}

// ---------------------------------------------------------------- reads

export interface ReadResult {
	id: string;
	path: string;
	version: number;
	content: string;
	updatedAt: Date;
	/** The note itself is protected (folders can also protect it; see getNoteMetadata). */
	isProtected: boolean;
	section?: string;
	/** Each heading with the `section` value that chooses it alone (null when none can). */
	outline?: OutlineEntry[];
}

export async function readNote(
	scope: Scope,
	rawPath: string,
	opts: { section?: string; outline?: boolean } = {}
): Promise<ReadResult> {
	const path = normalizeNotePath(rawPath);
	const flags = await folderFlags(scope.userId);
	const row = await loadVisible(scope, flags, path);
	const base = {
		id: row.id,
		path: row.path,
		version: row.version,
		updatedAt: row.updatedAt,
		isProtected: row.isProtected
	};
	if (opts.outline) {
		return { ...base, content: '', outline: sectionOutline(row.content) };
	}
	if (opts.section) {
		const h = sectionOrThrow(row.content, opts.section);
		return { ...base, section: h.text, content: sliceLines(row.content, h.line, h.endLine) };
	}
	return { ...base, content: row.content };
}

function sectionOrThrow(content: string, heading: string): Heading {
	try {
		return findSection(content, heading);
	} catch (err) {
		if (err instanceof SectionError) throw new NoteError('invalid_request', err.message);
		throw err;
	}
}

export interface ListFilters {
	folder?: string;
	name?: string;
	tag?: string;
	modifiedAfter?: Date;
	sortBy?: 'name' | 'modified';
	limit?: number;
	/** Leaves out the notes of the Demo folder (site only, for the onboarding). */
	withoutDemo?: boolean;
}

export interface NoteSummary {
	path: string;
	updatedAt: Date;
	size: number;
	version: number;
}

export async function listNotes(scope: Scope, filters: ListFilters = {}): Promise<NoteSummary[]> {
	const flags = await folderFlags(scope.userId);
	const conds: SQL[] = [visibleWhere(scope, flags)];
	if (filters.folder) {
		const f = normalizeFolderPath(filters.folder);
		if (f) conds.push(startsWith(`${f}/`));
	}
	if (filters.name) conds.push(sql`${shownPath(scope)} ilike ${`%${escapeLike(filters.name)}%`}`);
	if (filters.tag) conds.push(sql`${filters.tag.replace(/^#/, '')} = any(${note.tags})`);
	if (filters.modifiedAfter) conds.push(gt(note.updatedAt, filters.modifiedAfter));
	if (filters.withoutDemo) conds.push(eq(note.isDemo, false));
	const limit = Math.min(Math.max(filters.limit ?? 100, 1), 500);
	return db
		.select({
			path: note.path,
			updatedAt: note.updatedAt,
			size: sql<number>`octet_length(${note.content})`.mapWith(Number),
			version: note.version
		})
		.from(note)
		.where(and(...conds))
		.orderBy(filters.sortBy === 'modified' ? desc(note.updatedAt) : asc(note.path))
		.limit(limit);
}

export interface NoteWithContent {
	path: string;
	content: string;
	updatedAt: Date;
	version: number;
}

/**
 * Every name `isPlaybookPath` accepts has these letters in order once decomposed; the
 * database narrows the notes with it and `isPlaybookPath` decides.
 */
const PLAYBOOK_NAME_CANDIDATE = '(^|/)[^/]*p[^/]*l[^/]*a[^/]*y[^/]*b[^/]*o[^/]*o[^/]*k[^/]*$';

/**
 * Visible notes with their content, for features built on top of notes (skills,
 * session start). `folderNamed` keeps notes directly inside a folder with that name,
 * at any depth (e.g. every `Skills/<note>.md`); `playbooks` keeps the notes named
 * like a playbook, in any folder.
 */
export async function notesWithContent(
	scope: Scope,
	filter: { folder?: string; folderNamed?: string; playbooks?: boolean; limit?: number } = {}
): Promise<NoteWithContent[]> {
	const flags = await folderFlags(scope.userId);
	const conds: SQL[] = [visibleWhere(scope, flags)];
	if (filter.folder) {
		const f = normalizeFolderPath(filter.folder);
		if (f) conds.push(startsWith(`${f}/`));
	}
	if (filter.folderNamed) {
		const name = filter.folderNamed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		conds.push(sql`${note.path} ~ ${`(^|/)${name}/[^/]+$`}`);
	}
	if (filter.playbooks) {
		conds.push(sql`lower(normalize(${note.path}, NFD)) ~ ${PLAYBOOK_NAME_CANDIDATE}`);
	}
	const rows = await db
		.select({
			path: note.path,
			content: note.content,
			updatedAt: note.updatedAt,
			version: note.version
		})
		.from(note)
		.where(and(...conds))
		.orderBy(desc(note.updatedAt))
		.limit(Math.min(Math.max(filter.limit ?? 200, 1), 1000));
	return filter.playbooks ? rows.filter((r) => isPlaybookPath(r.path)) : rows;
}

/** The paths of the visible notes directly inside a folder (not its sub-folders). */
export async function notesDirectlyIn(
	scope: Scope,
	rawFolder: string
): Promise<{ path: string }[]> {
	const f = normalizeFolderPath(rawFolder);
	if (!f) return [];
	const flags = await folderFlags(scope.userId);
	return db
		.select({ path: note.path })
		.from(note)
		.where(
			and(
				visibleWhere(scope, flags),
				startsWith(`${f}/`),
				sql`strpos(substr(${note.path}, ${f.length + 2}), '/') = 0`
			)
		)
		.orderBy(asc(note.path));
}

function escapeLike(value: string): string {
	return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export interface FolderSummary {
	id: string;
	path: string;
	notes: number;
	/** Private itself or inside a private folder. */
	isPrivate: boolean;
	/** Protected itself or inside a protected folder. */
	isProtected: boolean;
	/** The folder's own flags, as set by the person. */
	ownPrivate: boolean;
	ownProtected: boolean;
}

export async function listFolders(scope: Scope): Promise<FolderSummary[]> {
	const flags = await folderFlags(scope.userId);
	const folders = await db
		.select({
			id: folder.id,
			path: folder.path,
			isPrivate: folder.isPrivate,
			isProtected: folder.isProtected
		})
		.from(folder)
		.where(eq(folder.ownerId, scope.userId))
		.orderBy(asc(folder.path));
	const notes = await db.select({ path: note.path }).from(note).where(visibleWhere(scope, flags));
	const counts = new Map<string, number>();
	for (const n of notes) {
		const parent = n.path.includes('/') ? n.path.slice(0, n.path.lastIndexOf('/')) : '';
		counts.set(parent, (counts.get(parent) ?? 0) + 1);
	}
	return folders
		.filter((f) => canSeeFolder(scope, flags, f.path))
		.map((f) => ({
			id: f.id,
			path: f.path,
			notes: counts.get(f.path) ?? 0,
			isPrivate: f.isPrivate || flags.privatePaths.some((p) => isWithin(f.path, p)),
			isProtected: f.isProtected || flags.protectedPaths.some((p) => isWithin(f.path, p)),
			ownPrivate: f.isPrivate,
			ownProtected: f.isProtected
		}));
}

export async function listTags(scope: Scope): Promise<{ tag: string; count: number }[]> {
	const flags = await folderFlags(scope.userId);
	const rows = await db.execute<{ tag: string; count: number }>(sql`
		select t.tag, count(*)::int as count
		from ${note}, unnest(${note.tags}) as t(tag)
		where ${visibleWhere(scope, flags)}
		group by t.tag
		order by count desc, t.tag asc`);
	return [...rows];
}

export interface NoteMetadata {
	path: string;
	version: number;
	frontmatter: Record<string, unknown>;
	tags: string[];
	links: string[];
	backlinks: string[];
	headings: Pick<Heading, 'depth' | 'text' | 'line'>[];
	size: number;
	createdAt: Date;
	updatedAt: Date;
	isProtected: boolean;
}

/** Targets a wikilink to `path` may use: the bare name, or the path with or without `.md`. */
function linkTargetsFor(path: string): string[] {
	return [...new Set([noteNameFromPath(path), path.replace(/\.md$/i, ''), path])];
}

/**
 * The note each wikilink target points to, among the notes the scope can open (`linkResolver`
 * decides between them). A target whose note the scope cannot open maps to null, like a
 * target with no note at all. Only the notes the targets can name are read.
 */
export async function resolveLinkTargets(
	scope: Scope,
	targets: string[],
	q: Tx | typeof db = db
): Promise<Map<string, string | null>> {
	const keys = [...new Set(targets.map(linkKey).filter(Boolean))];
	const resolved = new Map<string, string | null>();
	if (keys.length === 0) {
		for (const t of targets) resolved.set(t, null);
		return resolved;
	}
	const flags = await folderFlags(scope.userId, q);
	const rows = await q
		.select({ path: note.path })
		.from(note)
		.where(and(visibleWhere(scope, flags), linkKeysWhere(note.path, keys)))
		.orderBy(asc(note.path));
	const pick = linkResolver(rows.map((r) => r.path));
	for (const t of targets) resolved.set(t, pick(t));
	return resolved;
}

/** An agent acts, and not the person on the site (whose scope in a team space is an agent's). */
function agentActs(scope: Scope): boolean {
	return scope.teamSpace ? scope.teamSpace === 'agent' : scope.agent;
}

/**
 * Of these note paths, the ones that a link by the bare note name opens for the scope. For an
 * agent, none: its owner's bare names resolve across notes the agent cannot see, and checking
 * those would tell the agent they exist.
 */
async function bareNameOpens(
	scope: Scope,
	paths: string[],
	q: Tx | typeof db
): Promise<Set<string>> {
	if (paths.length === 0 || agentActs(scope)) return new Set();
	const opens = await resolveLinkTargets(scope, paths.map(noteNameFromPath), q);
	return new Set(paths.filter((p) => opens.get(noteNameFromPath(p)) === p));
}

/** A link target that names a note's earlier path: where that note was (`from`) and is now (`to`). */
export interface MovedTarget {
	target: string;
	from: string;
	to: string;
}

/**
 * The person on the site in their own notebook or in a team space: the scopes with moved-link
 * notices. A team space hides nothing from its members; inside a share the earlier paths and
 * the names belong to the owner.
 */
function hasMovedLinkNotices(scope: Scope): boolean {
	if (scope.teamSpace) return scope.teamSpace === 'site';
	return !scope.agent && scope.pathBase === undefined && scope.folderPaths === null;
}

/**
 * For targets that open no note now, the note that had a matching path before, matched like
 * `linkResolver` matches (the path first, then the name for a target without `/`), the most
 * recent such path winning, and inside a team space only earlier paths in the space. Only in
 * the person's own notebook and in a team space (`hasMovedLinkNotices`); none elsewhere.
 */
export async function movedLinkTargets(
	scope: Scope,
	targets: string[],
	q: Tx | typeof db = db
): Promise<MovedTarget[]> {
	const wanted = [...new Set(targets)].filter((t) => linkKey(t));
	if (wanted.length === 0 || !hasMovedLinkNotices(scope)) return [];
	const keys = [...new Set(wanted.map(linkKey))];
	const flags = await folderFlags(scope.userId, q);
	const rows = await q
		.select({ from: noteVersion.path, to: note.path })
		.from(noteVersion)
		.innerJoin(note, eq(note.id, noteVersion.noteId))
		.where(
			and(
				linkKeysWhere(noteVersion.path, keys),
				sql`${noteVersion.path} <> ${note.path}`,
				...pathWhere(scope, flags, noteVersion.path),
				visibleWhere(scope, flags),
				// The versions that put the note at a new path: a create, a move, a restore under a new name.
				inArray(noteVersion.kind, ['create', 'move', 'restore']),
				or(
					ne(noteVersion.kind, 'restore'),
					sql`exists (select 1 from ${noteVersion} as earlier where earlier.note_id = ${noteVersion.noteId} and earlier.version = ${noteVersion.version} - 1 and earlier.path <> ${noteVersion.path})`
				)
			)
		)
		.orderBy(desc(noteVersion.createdAt), desc(noteVersion.version));
	const moved: MovedTarget[] = [];
	for (const target of wanted) {
		const key = linkKey(target);
		const hit =
			rows.find((r) => linkKey(r.from) === key) ??
			(key.includes('/') ? undefined : rows.find((r) => linkKey(noteNameFromPath(r.from)) === key));
		if (hit) moved.push({ target, from: hit.from, to: hit.to });
	}
	return moved;
}

/**
 * Rewrites each moved target to the note's place now, leaving every other link alone. A bare
 * name stays bare only for a note in `bareOpens`; otherwise it becomes the note's path.
 */
export function fixMovedLinks(
	content: string,
	moved: MovedTarget[],
	bareOpens: Set<string>
): string {
	return moved.reduce((text, m) => {
		const bareName = !linkKey(m.target).includes('/');
		return rewriteLinks(text, m.from, m.to, { bareName, bareAsPath: !bareOpens.has(m.to) });
	}, content);
}

/**
 * Repairs, in this one note, the links to notes that moved: those that open no note now and name
 * an earlier path of a note. Only in the person's own notebook and in a team space, for whoever
 * may change the note; refused inside a share. Recorded as an update on the site.
 */
export async function repairMovedLinks(
	scope: Scope,
	rawPath: string
): Promise<{ path: string; fixed: number; version: number }> {
	const path = normalizeNotePath(rawPath);
	if (!hasMovedLinkNotices(scope)) {
		throw new NoteError(
			'forbidden',
			'Links are fixed only on the site, outside shared folders',
			'access'
		);
	}
	return db.transaction(async (tx) => {
		const flags = await folderFlags(scope.userId, tx);
		const row = await loadVisible(scope, flags, path, tx, true);
		assertWritable(scope, flags, path, row);
		const targets = [...new Set(analyzeNote(row.content, row.path).links.map((l) => l.target))];
		const plain = targets.filter((t) => !t.trim().startsWith('@'));
		const resolved = await resolveLinkTargets(scope, plain, tx);
		const moved = await movedLinkTargets(
			scope,
			plain.filter((t) => resolved.get(t) === null),
			tx
		);
		const bare = moved.filter((m) => !linkKey(m.target).includes('/')).map((m) => m.to);
		const content = fixMovedLinks(row.content, moved, await bareNameOpens(scope, bare, tx));
		if (content === row.content) return { path, fixed: 0, version: row.version };
		const updated = await updateContent(tx, scope, row, content);
		return { path, fixed: moved.length, version: updated.version };
	});
}

export async function getNoteMetadata(scope: Scope, rawPath: string): Promise<NoteMetadata> {
	const path = normalizeNotePath(rawPath);
	const flags = await folderFlags(scope.userId);
	const row = await loadVisible(scope, flags, path);
	const backlinks = await db
		.select({ path: note.path })
		.from(note)
		.where(and(visibleWhere(scope, flags), linksAny(linkTargetsFor(path))))
		.orderBy(asc(note.path));
	const a = analyzeNote(row.content, row.path);
	return {
		path: row.path,
		version: row.version,
		frontmatter: row.frontmatter,
		tags: row.tags,
		links: row.links,
		backlinks: backlinks.map((b) => b.path).filter((p) => p !== row.path),
		headings: a.headings.map(({ depth, text, line }) => ({ depth, text, line })),
		size: Buffer.byteLength(row.content),
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
		isProtected: row.isProtected || flags.protectedPaths.some((p) => isWithin(row.path, p))
	};
}

export interface SearchHit {
	path: string;
	/** The note's front matter `description`, on one line, or null when it has none. */
	description: string | null;
	/** Plain text around the matches, on one line, with each match wrapped in `**`. */
	excerpt: string;
	/** The same excerpt in parts, for a page that marks the matches itself. */
	parts: ExcerptPart[];
}

export async function searchNotes(scope: Scope, query: string, limit = 20): Promise<SearchHit[]> {
	const q = query.trim();
	if (!q) throw new NoteError('invalid_request', 'Search text is required');
	if ([...q].length > MAX_SEARCH_CHARS) {
		throw new NoteError('invalid_request', `Search text is at most ${MAX_SEARCH_CHARS} characters`);
	}
	const flags = await folderFlags(scope.userId);
	const tsq = sql`websearch_to_tsquery('simple', ${q})`;
	const rows = await db
		.select({ path: note.path, content: note.content, frontmatter: note.frontmatter })
		.from(note)
		.where(
			and(
				visibleWhere(scope, flags),
				or(sql`${note.search} @@ ${tsq}`, sql`${shownPath(scope)} ilike ${`%${escapeLike(q)}%`}`)
			)
		)
		.orderBy(desc(sql`ts_rank(${note.search}, ${tsq})`), asc(note.path))
		.limit(Math.min(Math.max(limit, 1), 100));
	if (rows.length === 0) return [];
	// The excerpt comes from the note as a person reads it (no front matter, no markdown
	// symbols); PostgreSQL picks the fragments and marks the matches, as the search matched.
	const texts = rows.map((r) => plainText(r.content));
	const marked = await db.execute<{ i: number; h: string }>(sql`
		select (x.ord - 1)::int as i,
			${withoutSearchMarks(sql`ts_headline('simple', ${searchText(sql`x.t`)}, ${tsq}, ${HEADLINE_OPTIONS})`)} as h
		from unnest(array[${sql.join(
			texts.map((t) => sql`${t}`),
			sql`, `
		)}]::text[]) with ordinality as x(t, ord)`);
	const byIndex = new Map(marked.map((r) => [Number(r.i), r.h]));
	return rows.map((r, i) => {
		const parts = excerptParts(byIndex.get(i) ?? '');
		return {
			path: r.path,
			description: noteDescription(r.frontmatter),
			excerpt: excerptLine(parts),
			parts
		};
	});
}

/** The longest search text, in characters. */
export const MAX_SEARCH_CHARS = 1000;

/** Two short fragments around the matches, each match between the plain-text markers. */
const HEADLINE_OPTIONS = `MaxFragments=2, MaxWords=25, MinWords=8, StartSel=${MATCH_START}, StopSel=${MATCH_END}, FragmentDelimiter=" … "`;

// ---------------------------------------------------------------- writes

export interface WriteResult {
	path: string;
	version: number;
	created: boolean;
}

export async function writeNote(
	scope: Scope,
	rawPath: string,
	content: string,
	opts: {
		expectedVersion?: number;
		/** Site only: the id of the note the edit form was loaded with. */
		expectedId?: string;
		/** Site only: a starter-vault note, which never counts toward the note limit. */
		template?: boolean;
		/** Site only: a note of the Demo folder, counted like a starter-vault note. */
		demo?: boolean;
	} = {}
): Promise<WriteResult> {
	const path = normalizeNotePath(rawPath);
	assertNoteSize(content);
	try {
		const result = await db.transaction(async (tx) => {
			const flags = await folderFlags(scope.userId, tx);
			// A path the caller cannot see (a private folder, outside the connection's folders)
			// answers as a missing note, so a write never tells that the folder exists.
			if (!canSeePath(scope, flags, path)) throw notFound(path);
			const [existing] = await tx
				.select()
				.from(note)
				.where(and(eq(note.ownerId, scope.userId), eq(note.path, path), isNull(note.deletedAt)))
				.for('update');
			assertWritable(scope, flags, path, existing);
			if (existing) {
				checkVersion(existing, opts.expectedVersion, opts.expectedId);
				const updated = await updateContent(tx, scope, existing, content);
				return { path, version: updated.version, created: false };
			}
			if (
				(opts.expectedVersion !== undefined && opts.expectedVersion !== 0) ||
				opts.expectedId !== undefined
			)
				throw notFound(path);
			const demo = Boolean(opts.demo) && !scope.agent;
			const template = (Boolean(opts.template) && !scope.agent) || demo;
			if (!template) await assertCanCreateNote(scope.userId, tx);
			// Starter-vault notes count toward the storage cap like any other note.
			await assertCanStore(scope.userId, Buffer.byteLength(content, 'utf8'), tx, { create: true });
			await ensureFolders(tx, scope.userId, path);
			const [created] = await tx
				.insert(note)
				.values({
					ownerId: scope.userId,
					path,
					content,
					isTemplate: template,
					isDemo: demo,
					...derived(content, path)
				})
				.returning();
			await recordVersion(tx, scope, created, 'create');
			return { path, version: created.version, created: true };
		});
		if (result.created) {
			afterNoteCreated(scope.userId).catch((err: unknown) =>
				logger.warn({ err }, 'plan emails not checked')
			);
		}
		return result;
	} catch (err) {
		if (err instanceof LimitError) await recordRefusedCreate(scope.userId);
		if (isUniqueViolation(err))
			throw new NoteError('conflict', `"${path}" was created at the same time. Try again.`);
		throw err;
	}
}

/**
 * Creates starter notes on the site (a starter vault, or the Demo folder with `demo`) in one
 * transaction, with the rules `writeNote` applies to a new template note there: the parse, a
 * version each, the storage cap and no note limit. A path that has a note keeps it. The storage
 * cap stops at the first note that does not fit, keeping those before it. The notes get
 * timestamps in their order, so the last one leads the recent notes. Returns the paths created.
 */
export async function createTemplateNotes(
	userId: string,
	notes: { path: string; content: string }[],
	opts: { demo?: boolean } = {}
): Promise<{ created: string[]; storageFull: boolean }> {
	const scope = siteScope(userId);
	const wanted = notes.map((n) => ({ path: normalizeNotePath(n.path), content: n.content }));
	for (const n of wanted) assertNoteSize(n.content);
	if (wanted.length === 0) return { created: [], storageFull: false };
	const demo = Boolean(opts.demo);
	const result = await db.transaction(async (tx) => {
		const existing = await tx
			.select({ path: note.path })
			.from(note)
			.where(
				and(
					eq(note.ownerId, userId),
					inArray(
						note.path,
						wanted.map((n) => n.path)
					),
					isNull(note.deletedAt)
				)
			)
			.for('update');
		const taken = new Set(existing.map((r) => r.path));
		const use = await storageUse(userId, tx);
		const fitting: typeof wanted = [];
		let storageFull = false;
		for (const n of wanted) {
			if (taken.has(n.path)) continue;
			const bytes = Buffer.byteLength(n.content, 'utf8');
			if (!fitsStorage(use, bytes, { create: true })) {
				storageFull = true;
				break;
			}
			if (use) use.stored += bytes;
			taken.add(n.path);
			fitting.push(n);
		}
		if (fitting.length === 0) return { created: [], storageFull };
		await ensureFolders(tx, userId, ...fitting.map((n) => n.path));
		const rows = await tx
			.insert(note)
			.values(
				fitting.map((n, i) => {
					const at = sql`now() + ${sql.raw(String(i))} * interval '1 millisecond'`;
					return {
						ownerId: userId,
						path: n.path,
						content: n.content,
						isTemplate: true,
						isDemo: demo,
						createdAt: at,
						updatedAt: at,
						...derived(n.content, n.path)
					};
				})
			)
			// A note created at the same moment keeps its place, as a conflict does in `writeNote`.
			.onConflictDoNothing()
			.returning();
		await recordVersions(tx, scope, rows, 'create');
		const made = new Set(rows.map((r) => r.path));
		return { created: fitting.filter((n) => made.has(n.path)).map((n) => n.path), storageFull };
	});
	if (result.created.length > 0) {
		afterNoteCreated(userId).catch((err: unknown) =>
			logger.warn({ err }, 'plan emails not checked')
		);
	}
	return result;
}

export interface EditInput {
	operation: 'append' | 'prepend' | 'replace';
	content: string;
	oldText?: string;
	section?: string;
	expectedVersion?: number;
}

export function applyEdit(current: string, input: EditInput): string {
	const { operation, content } = input;
	if (operation === 'replace' && input.oldText !== undefined) {
		const region = input.section ? sectionOrThrow(current, input.section) : null;
		const text = region ? sliceLines(current, region.line, region.endLine) : current;
		const count = text.split(input.oldText).length - 1;
		if (input.oldText === '' || count === 0) {
			throw new NoteError('invalid_request', 'old_text was not found in the note');
		}
		if (count > 1)
			throw new NoteError(
				'invalid_request',
				`old_text matches ${count} times; it must match exactly once`
			);
		const replaced = text.replace(input.oldText, () => content);
		return region ? spliceLines(current, region.line, region.endLine, replaced) : replaced;
	}
	if (input.section) {
		const h = sectionOrThrow(current, input.section);
		if (operation === 'replace') {
			const headingLine = sliceLines(current, h.line, h.line);
			return spliceLines(
				current,
				h.line,
				h.endLine,
				`${headingLine}\n${content.replace(/\n+$/, '')}\n`
			);
		}
		if (operation === 'prepend') {
			const headingLine = sliceLines(current, h.line, h.line);
			return spliceLines(current, h.line, h.line, `${headingLine}\n${content.replace(/\n+$/, '')}`);
		}
		const sectionText = sliceLines(current, h.line, h.endLine).replace(/\n+$/, '');
		return spliceLines(
			current,
			h.line,
			h.endLine,
			`${sectionText}\n${content.replace(/\n+$/, '')}\n`
		);
	}
	if (operation === 'replace') {
		throw new NoteError('invalid_request', 'replace needs old_text, or a section to replace');
	}
	if (operation === 'prepend') {
		const { frontmatterBlock, body } = splitFrontmatter(current);
		const block =
			frontmatterBlock && !frontmatterBlock.endsWith('\n')
				? `${frontmatterBlock}\n`
				: frontmatterBlock;
		return `${block}${content.replace(/\n+$/, '')}\n${body}`;
	}
	const sep = current === '' || current.endsWith('\n') ? '' : '\n';
	return `${current}${sep}${content}`;
}

export async function editNote(
	scope: Scope,
	rawPath: string,
	input: EditInput
): Promise<WriteResult> {
	const path = normalizeNotePath(rawPath);
	return db.transaction(async (tx) => {
		const flags = await folderFlags(scope.userId, tx);
		const row = await loadVisible(scope, flags, path, tx, true);
		assertWritable(scope, flags, path, row);
		checkVersion(row, input.expectedVersion);
		const updated = await updateContent(tx, scope, row, applyEdit(row.content, input));
		return { path, version: updated.version, created: false };
	});
}

export async function deleteNote(
	scope: Scope,
	rawPath: string,
	opts: { expectedVersion?: number } = {}
): Promise<{ path: string }> {
	const path = normalizeNotePath(rawPath);
	return db.transaction(async (tx) => {
		const flags = await folderFlags(scope.userId, tx);
		const row = await loadVisible(scope, flags, path, tx, true);
		assertWritable(scope, flags, path, row);
		checkVersion(row, opts.expectedVersion);
		await moveToTrash(tx, scope, row);
		return { path };
	});
}

async function moveToTrash(tx: Tx, scope: Scope, row: NoteRow): Promise<void> {
	const [deleted] = await tx
		.update(note)
		.set({ deletedAt: new Date(), version: row.version + 1, updatedAt: new Date() })
		.where(eq(note.id, row.id))
		.returning();
	await recordVersion(tx, scope, deleted, 'delete');
}

/**
 * Rewrites `[[old]]` style links to `newPath`, keeping headings and aliases. With `bareName`,
 * a link by the old note name follows too: as the new name, or with `bareAsPath` as the new
 * path, for when the new name would open another note.
 */
export function rewriteLinks(
	content: string,
	oldPath: string,
	newPath: string,
	opts: { bareName: boolean; bareAsPath?: boolean } = { bareName: true }
): string {
	const oldKey = linkKey(oldPath);
	const oldName = linkKey(noteNameFromPath(oldPath));
	const newName = noteNameFromPath(newPath);
	const newNoExt = newPath.replace(/\.md$/i, '');
	return content.replace(WIKILINK, (whole, target: string, heading?: string, alias?: string) => {
		// Matched like `linkResolver` matches; a `.md` the person wrote stays.
		const key = linkKey(target);
		const ext = /\.md\s*$/i.test(target) ? '.md' : '';
		let replacement: string | null = null;
		if (key === oldKey) replacement = `${newNoExt}${ext}`;
		else if (opts.bareName && key === oldName && !key.includes('/'))
			replacement = `${opts.bareAsPath ? newNoExt : newName}${ext}`;
		if (replacement === null) return whole;
		return `[[${replacement}${heading !== undefined ? `#${heading}` : ''}${alias !== undefined ? `|${alias}` : ''}]]`;
	});
}

export interface MoveResult {
	from: string;
	to: string;
	version: number;
	updatedLinks: string[];
}

/**
 * Moves a note and rewrites the wikilinks that point to it in the notes the caller
 * can change. Notes outside the caller's scope, in private folders or protected keep
 * their links untouched: an agent never changes or learns about them.
 */
export async function moveNote(scope: Scope, rawFrom: string, rawTo: string): Promise<MoveResult> {
	const from = normalizeNotePath(rawFrom);
	const to = normalizeNotePath(rawTo);
	if (from === to)
		throw new NoteError('invalid_request', 'The new path is the same as the current one');
	try {
		return await db.transaction(async (tx) => {
			const flags = await folderFlags(scope.userId, tx);
			return moveInTx(tx, scope, flags, from, to, { bareNames: true });
		});
	} catch (err) {
		if (isUniqueViolation(err)) throw new NoteError('exists', `A note already exists at "${to}"`);
		throw err;
	}
}

/**
 * The move itself, inside the caller's transaction. With `bareNames` false, links by the
 * bare note name are left alone: the name does not change when its folder is renamed.
 */
async function moveInTx(
	tx: Tx,
	scope: Scope,
	flags: FolderFlags,
	from: string,
	to: string,
	opts: { bareNames: boolean }
): Promise<MoveResult> {
	const row = await loadVisible(scope, flags, from, tx, true);
	assertWritable(scope, flags, from, row);
	if (!canSeePath(scope, flags, to)) throw notFound(to);
	assertWritable(scope, flags, to);
	const [clash] = await tx
		.select({ id: note.id })
		.from(note)
		.where(and(eq(note.ownerId, scope.userId), eq(note.path, to), isNull(note.deletedAt)));
	if (clash) throw new NoteError('exists', `A note already exists at "${to}"`);

	await ensureFolders(tx, scope.userId, to);
	const [moved] = await tx
		.update(note)
		.set({ path: to, version: row.version + 1, updatedAt: new Date() })
		.where(eq(note.id, row.id))
		.returning();
	await recordVersion(tx, scope, moved, 'move', from);

	// A bare-name link only points here if no other live note has the same name. Inside a share
	// bare names stay: they resolve for the owner among notes the actor cannot see. A team space
	// hides nothing from its members.
	const oldName = noteNameFromPath(from);
	const bareNames =
		opts.bareNames && (scope.pathBase === undefined || scope.teamSpace !== undefined);
	const sameName = bareNames
		? await tx
				.select({ id: note.id })
				.from(note)
				.where(
					and(
						visibleWhere(scope, flags),
						or(
							sql`lower(${note.path}) = lower(${`${oldName}.md`})`,
							sql`${note.path} ilike ${`%/${escapeLike(oldName)}.md`}`
						)
					)
				)
		: [];
	const bareName = bareNames && sameName.length === 0;
	const targets = linkTargetsFor(from).filter((t) => t !== oldName || bareName);
	if (bareName) targets.push(`${oldName}.md`);
	const linking = targets.length
		? await tx
				.select()
				.from(note)
				.where(and(visibleWhere(scope, flags), linksAny(targets)))
				.orderBy(asc(note.id))
				.for('update')
		: [];
	const bareAsPath =
		bareName && linking.length > 0 && !(await bareNameOpens(scope, [to], tx)).has(to);
	const updatedLinks: string[] = [];
	for (const other of linking) {
		const source = other.id === moved.id ? moved : other;
		if (!isWritable(scope, flags, source)) continue;
		const rewritten = rewriteLinks(source.content, from, to, { bareName, bareAsPath });
		if (rewritten !== source.content) {
			await updateContent(tx, scope, source, rewritten);
			updatedLinks.push(source.path);
		}
	}
	return { from, to, version: moved.version, updatedLinks };
}

// ---------------------------------------------------------------- folders

/** Whether the caller may change, move or delete this note. */
export async function canChangeNote(scope: Scope, rawPath: string): Promise<boolean> {
	const path = normalizeNotePath(rawPath);
	const flags = await folderFlags(scope.userId);
	return isWritable(scope, flags, await loadVisible(scope, flags, path));
}

function folderNotFound(path: string): NoteError {
	return new NoteError('not_found', `Folder not found: "${path}"`);
}

function requiredFolderPath(raw: string): string {
	const path = normalizeFolderPath(raw);
	if (!path) throw new NoteError('invalid_path', 'A folder path is required');
	return path;
}

/** Creates an empty folder and the folders above it. Folders are not notes: no limit applies. */
export async function createFolder(scope: Scope, rawPath: string): Promise<{ path: string }> {
	const path = requiredFolderPath(rawPath);
	return db.transaction(async (tx) => {
		const flags = await folderFlags(scope.userId, tx);
		if (!canSeePath(scope, flags, folderProbe(path))) throw folderNotFound(path);
		assertWritable(scope, flags, folderProbe(path));
		const [existing] = await tx
			.select({ id: folder.id })
			.from(folder)
			.where(and(eq(folder.ownerId, scope.userId), eq(folder.path, path)));
		if (existing) throw new NoteError('exists', `A folder already exists at "${path}"`);
		await ensureFolders(tx, scope.userId, folderProbe(path));
		return { path };
	});
}

/** The folder and every folder below it, locked, or not_found when the caller cannot see it. */
async function lockFolderTree(tx: Tx, scope: Scope, flags: FolderFlags, path: string) {
	if (!canSeePath(scope, flags, folderProbe(path))) throw folderNotFound(path);
	const rows = await tx
		.select()
		.from(folder)
		.where(
			and(
				eq(folder.ownerId, scope.userId),
				or(eq(folder.path, path), sql`starts_with(${folder.path}, ${`${path}/`})`)
			)
		)
		.orderBy(asc(folder.path))
		.for('update');
	if (!rows.some((r) => r.path === path)) throw folderNotFound(path);
	return rows;
}

/** The live notes of a folder and its sub-folders, locked. */
async function lockNotesWithin(tx: Tx, userId: string, path: string): Promise<NoteRow[]> {
	return tx
		.select()
		.from(note)
		.where(and(eq(note.ownerId, userId), isNull(note.deletedAt), startsWith(`${path}/`)))
		.orderBy(asc(note.path))
		.for('update');
}

/**
 * Refuses when anything inside the folder would be changed against the caller's rights.
 * For an agent scope (a recipient in a shared folder, a member in a team space) a private
 * sub-folder stays unnamed: the refusal only says that part of the folder cannot change.
 */
function assertTreeWritable(
	scope: Scope,
	flags: FolderFlags,
	folders: (typeof folder.$inferSelect)[],
	notes: NoteRow[]
): void {
	if (scope.agent && folders.some((f) => f.isPrivate)) {
		throw new NoteError('read_only', 'Part of this folder cannot be changed', 'hidden');
	}
	for (const n of notes) {
		if (!canSeePath(scope, flags, n.path)) {
			throw new NoteError('read_only', 'Part of this folder cannot be changed', 'hidden');
		}
		assertWritable(scope, flags, n.path, n);
	}
}

/** Refuses a folder move that takes any path inside the folder over the cap. */
async function assertFitsPathCap(
	tx: Tx,
	userId: string,
	from: string,
	to: string,
	folders: (typeof folder.$inferSelect)[],
	notes: NoteRow[]
): Promise<void> {
	const [binned] = await tx
		.select({ longest: sql<number | null>`max(char_length(${note.path}))`.mapWith(Number) })
		.from(note)
		.where(and(eq(note.ownerId, userId), isNotNull(note.deletedAt), startsWith(`${from}/`)));
	// Note paths count without their `.md`, as `normalizeNotePath` counts them.
	const longest = Math.max(
		...folders.map((f) => f.path.length),
		...notes.map((n) => n.path.length - 3),
		(binned?.longest ?? 0) - 3
	);
	if (to.length - from.length + longest > MAX_PATH_LENGTH) {
		throw new NoteError('invalid_path', 'In that place a path gets too long', 'too_long');
	}
}

/**
 * Refuses a move that puts a shared folder under a private one, whose content no assistant
 * may see, or that nests two shares with the same person, which `createShare` refuses too.
 * Declined shares give nothing and do not count. Inside a mount the refusal names nothing:
 * the owner's other shares stay unknown to the caller.
 */
async function assertMoveKeepsShares(
	tx: Tx,
	scope: Scope,
	flags: FolderFlags,
	folders: (typeof folder.$inferSelect)[],
	to: string
): Promise<void> {
	const shares = await tx
		.select({ folderId: share.folderId, email: share.granteeEmail, path: folder.path })
		.from(share)
		.innerJoin(folder, eq(folder.id, share.folderId))
		.where(and(eq(share.ownerId, scope.userId), ne(share.status, 'declined')));
	const moving = new Set(folders.map((f) => f.id));
	const inside = shares.filter((s) => moving.has(s.folderId));
	if (inside.length === 0) return;
	const refuse = (message: string, reason: 'private_share' | 'share_overlap') =>
		scope.agent
			? new NoteError('read_only', 'Part of this folder cannot be changed', 'hidden')
			: new NoteError('forbidden', message, reason);
	if (flags.privatePaths.some((p) => isWithin(to, p))) {
		throw refuse('A shared folder cannot go inside a private folder', 'private_share');
	}
	const above = new Set(
		shares.filter((s) => !moving.has(s.folderId) && isWithin(to, s.path)).map((s) => s.email)
	);
	if (inside.some((s) => above.has(s.email))) {
		throw refuse(
			'This folder and the folder it goes into are shared with the same person',
			'share_overlap'
		);
	}
}

/**
 * For each place a folder could move to (`parents`, '' for the top of the notebook), what the
 * move changes for others: whether it leaves a private folder, and the shared folder it enters.
 * Only for the person in their own notebook; other scopes get nothing.
 */
export async function folderMoveWarnings(
	scope: Scope,
	rawFrom: string,
	parents: string[]
): Promise<Record<string, FolderMoveWarnings>> {
	const from = requiredFolderPath(rawFrom);
	if (scope.agent) return {};
	const flags = await folderFlags(scope.userId);
	const shared = (
		await db
			.selectDistinct({ path: folder.path })
			.from(share)
			.innerJoin(folder, eq(folder.id, share.folderId))
			.where(and(eq(share.ownerId, scope.userId), ne(share.status, 'declined')))
	).map((s) => s.path);
	const privateNow =
		!flags.privatePaths.includes(from) &&
		flags.privatePaths.some((p) => p !== from && isWithin(from, p));
	const sharedNow = new Set(shared.filter((p) => p !== from && isWithin(from, p)));
	const out: Record<string, FolderMoveWarnings> = {};
	for (const parent of parents) {
		const around = (paths: string[]) =>
			parent === '' ? [] : paths.filter((p) => isWithin(parent, p));
		// The innermost shared folder it enters names the people who will see it.
		const entered = around(shared)
			.filter((p) => !sharedNow.has(p))
			.sort((a, b) => b.length - a.length);
		out[parent] = {
			leavesPrivate: privateNow && around(flags.privatePaths).length === 0,
			intoShare: entered.length > 0 ? (entered[0].split('/').at(-1) ?? entered[0]) : null
		};
	}
	return out;
}

export interface FolderRenameResult {
	from: string;
	to: string;
	/** How many notes moved with the folder. */
	moved: number;
	/** Notes whose links were rewritten, at their paths after the rename. */
	updatedLinks: string[];
}

/**
 * Renames or moves a folder with everything in it. Folder rows keep their ids, so private
 * and protected marks, shares and connection scopes follow the folder. Each note moves as
 * `move_note` would move it (a version each, links rewritten where the caller may write),
 * and the folder's notes in the recycle bin follow it, so restoring one brings it back
 * inside the renamed folder. All or nothing. A move to another parent keeps the share rules
 * (`assertMoveKeepsShares`), and no path may grow past the cap. A rename in place takes the
 * owner's shares lock too: `createShare` compares folder paths it reads one after the other.
 */
export async function renameFolder(
	scope: Scope,
	rawFrom: string,
	rawTo: string
): Promise<FolderRenameResult> {
	const from = requiredFolderPath(rawFrom);
	const to = requiredFolderPath(rawTo);
	if (from === to)
		throw new NoteError('invalid_request', 'The new path is the same as the current one');
	if (isWithin(to, from))
		throw new NoteError('invalid_request', 'A folder cannot move inside itself');
	const swap = (p: string) => (isWithin(p, from) ? `${to}${p.slice(from.length)}` : p);
	try {
		return await db.transaction(async (tx) => {
			// Before any row lock: a new share of the same owner waits, and so does this move.
			await lockOwnerShares(tx, scope.userId);
			let flags = await folderFlags(scope.userId, tx);
			const folders = await lockFolderTree(tx, scope, flags, from);
			if (!canSeePath(scope, flags, folderProbe(to))) throw folderNotFound(to);
			assertWritable(scope, flags, folderProbe(from));
			assertWritable(scope, flags, folderProbe(to));
			const [clash] = await tx
				.select({ id: folder.id })
				.from(folder)
				.where(and(eq(folder.ownerId, scope.userId), eq(folder.path, to)));
			if (clash) throw new NoteError('exists', `A folder already exists at "${to}"`);
			const notes = await lockNotesWithin(tx, scope.userId, from);
			assertTreeWritable(scope, flags, folders, notes);
			await assertFitsPathCap(tx, scope.userId, from, to, folders, notes);
			if (parentFolder(from) !== parentFolder(to)) {
				await assertMoveKeepsShares(tx, scope, flags, folders, to);
			}

			// Longest paths first, so no row ever takes a path another still holds.
			for (const f of [...folders].reverse()) {
				await tx
					.update(folder)
					.set({ path: swap(f.path), updatedAt: new Date() })
					.where(eq(folder.id, f.id));
			}
			await ensureFolders(tx, scope.userId, folderProbe(to));
			flags = await folderFlags(scope.userId, tx);

			const updated = new Set<string>();
			for (const n of notes) {
				const r = await moveInTx(tx, scope, flags, n.path, swap(n.path), { bareNames: false });
				r.updatedLinks.forEach((p) => updated.add(p));
			}
			await tx
				.update(note)
				.set({ path: sql`${to} || substr(${note.path}, ${from.length + 1})` })
				.where(
					and(eq(note.ownerId, scope.userId), isNotNull(note.deletedAt), startsWith(`${from}/`))
				);
			return {
				from,
				to,
				moved: notes.length,
				updatedLinks: [...new Set([...updated].map(swap))].sort()
			};
		});
	} catch (err) {
		if (isUniqueViolation(err))
			throw new NoteError('exists', `A folder or note already exists at "${to}"`);
		throw err;
	}
}

/**
 * Deletes a folder: every note in it and its sub-folders goes to the recycle bin (a
 * version each, as `delete_note` does), then the folders go. Refused for a folder that
 * is or holds a private, protected or shared folder, whose marks and shares a restored
 * note could not bring back.
 */
export async function deleteFolder(
	scope: Scope,
	rawPath: string
): Promise<{ path: string; deleted: number }> {
	const path = requiredFolderPath(rawPath);
	return db.transaction(async (tx) => {
		const flags = await folderFlags(scope.userId, tx);
		const folders = await lockFolderTree(tx, scope, flags, path);
		assertWritable(scope, flags, folderProbe(path));
		const notes = await lockNotesWithin(tx, scope.userId, path);
		assertTreeWritable(scope, flags, folders, notes);
		const hidden = (message: string, reason: 'marked' | 'shared') =>
			scope.agent
				? new NoteError('read_only', 'Part of this folder cannot be changed', 'hidden')
				: new NoteError('forbidden', message, reason);
		if (folders.some((f) => f.isPrivate || f.isProtected)) {
			throw hidden('This folder is or holds a private or protected folder', 'marked');
		}
		const ids = folders.map((f) => f.id);
		const [shared] = await tx
			.select({ id: share.id })
			.from(share)
			.where(inArray(share.folderId, ids))
			.limit(1);
		if (shared) throw hidden('This folder is or holds a shared folder', 'shared');

		for (const n of notes) await moveToTrash(tx, scope, n);
		await tx.delete(folder).where(inArray(folder.id, ids));
		return { path, deleted: notes.length };
	});
}

// ---------------------------------------------------------------- site helpers

export async function recentNotes(scope: Scope, limit = 10): Promise<NoteSummary[]> {
	return listNotes(scope, { sortBy: 'modified', limit });
}

/** The id of a live note the scope can see; not_found otherwise, as for a read. */
export async function noteIdAt(scope: Scope, rawPath: string): Promise<string> {
	const path = normalizeNotePath(rawPath);
	const flags = await folderFlags(scope.userId);
	return (await loadVisible(scope, flags, path)).id;
}

/**
 * Which note is at a path now, its version, and what its marks allow: protecting a note changes
 * neither its version nor its id.
 */
export interface NoteAt {
	id: string;
	version: number;
	/** The note's own mark (a protected folder does not set it). */
	isProtected: boolean;
	/** The scope may edit, rename, move and delete it. */
	canChange: boolean;
}

/** The live note the scope can see at a path, or null when there is none. */
export async function noteVersionAt(scope: Scope, rawPath: string): Promise<NoteAt | null> {
	const path = normalizeNotePath(rawPath);
	const flags = await folderFlags(scope.userId);
	if (!canSeePath(scope, flags, path)) return null;
	const [row] = await db
		.select({ id: note.id, version: note.version, isProtected: note.isProtected })
		.from(note)
		.where(and(eq(note.ownerId, scope.userId), eq(note.path, path), isNull(note.deletedAt)))
		.limit(1);
	if (!row) return null;
	return { ...row, canChange: isWritable(scope, flags, { path, isProtected: row.isProtected }) };
}

/** The live notes among `ids` that the scope can see, under the same rules as a listing. */
export async function notesByIds(
	scope: Scope,
	ids: string[]
): Promise<(NoteSummary & { id: string })[]> {
	if (ids.length === 0) return [];
	const flags = await folderFlags(scope.userId);
	return db
		.select({
			id: note.id,
			path: note.path,
			updatedAt: note.updatedAt,
			size: sql<number>`octet_length(${note.content})`.mapWith(Number),
			version: note.version
		})
		.from(note)
		.where(and(visibleWhere(scope, flags), inArray(note.id, ids)));
}

export async function setFolderFlags(
	userId: string,
	rawPath: string,
	flags: { isPrivate?: boolean; isProtected?: boolean }
): Promise<void> {
	const path = normalizeFolderPath(rawPath);
	await db
		.update(folder)
		.set({ ...flags, updatedAt: new Date() })
		.where(and(eq(folder.ownerId, userId), eq(folder.path, path)));
}

/** Site only: marks a folder private or protected. Sub-folders inherit the flag. */
export async function setFolderFlagsById(
	userId: string,
	folderId: string,
	flags: { isPrivate?: boolean; isProtected?: boolean }
): Promise<boolean> {
	const rows = await db
		.update(folder)
		.set({ ...flags, updatedAt: new Date() })
		.where(and(eq(folder.ownerId, userId), eq(folder.id, folderId)))
		.returning({ id: folder.id });
	return rows.length > 0;
}

/** Site only: marks a note protected (agents read it, never change it). */
export async function setNoteProtected(
	userId: string,
	rawPath: string,
	isProtected: boolean
): Promise<void> {
	const path = normalizeNotePath(rawPath);
	const rows = await db
		.update(note)
		.set({ isProtected })
		.where(and(eq(note.ownerId, userId), eq(note.path, path), isNull(note.deletedAt)))
		.returning({ id: note.id });
	if (rows.length === 0) throw notFound(path);
}

/** Site only: the person's own notes marked protected one by one, by path. */
export async function listProtectedNotes(userId: string): Promise<string[]> {
	const rows = await db
		.select({ path: note.path })
		.from(note)
		.where(and(eq(note.ownerId, userId), eq(note.isProtected, true), isNull(note.deletedAt)))
		.orderBy(asc(note.path));
	return rows.map((r) => r.path);
}

export async function folderIdsByPath(userId: string, paths: string[]): Promise<string[]> {
	if (paths.length === 0) return [];
	const rows = await db
		.select({ id: folder.id })
		.from(folder)
		.where(and(eq(folder.ownerId, userId), inArray(folder.path, paths)));
	return rows.map((r) => r.id);
}
