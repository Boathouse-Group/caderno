import {
	and,
	asc,
	desc,
	eq,
	getTableColumns,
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
import { mountWords, searchText, withoutSearchMarks } from '#lib/server/db/search-text.ts';
import { isInSkillsFolder, isLockedPath, isPlaybookPath } from '#lib/server/skills/constants.ts';
import { MAX_NOTE_BYTES, MAX_NOTE_KB } from '#lib/notes/limits.ts';
import {
	canBeMounted,
	fixedMountPath,
	isFixedMountPath,
	mountAt,
	mountKey,
	mountsWithin,
	siteMountPath
} from '#lib/notes/mount-path.ts';
import { isSkillsFolder } from '#lib/notes/skills.ts';
import {
	analyzeWithPlainText,
	excerptLine,
	excerptParts,
	MATCH_END,
	MATCH_START,
	unparsedExcerptText,
	type ExcerptPart
} from '#lib/markdown/plain.ts';
import {
	metaOf,
	parseLimits,
	storable,
	textHash,
	type KeptMeta,
	type NoteMeta
} from '#lib/server/render/note-parse.ts';
import { countCutParse, countsAsTry, parseStored } from './reparse';
import { folderPathChange, recordFolderChange } from './folder-changes';
import { inNotesTurn, newNoteKey, noteKey, TURN_WAIT_MS, type NoteTurn } from './turns';
import { scopeNow } from './scope-now';
import { assertNotSuspended } from '#lib/server/admin/suspension.ts';
import { inOwnerFolders } from '#lib/server/sharing/lock.ts';
import { followRenames, markRenamed } from '#lib/server/sharing/owner-rename.ts';
import {
	hasEverywhere,
	mountPath,
	mountsForScope,
	namesIn,
	namesMount,
	placedShares,
	takenByShare,
	type PlacedShare
} from '#lib/server/sharing/sharing.ts';
import { recordTeamNoteChange } from '#lib/server/teams/audit.ts';
import {
	linkKey,
	linkResolver,
	noteDescription,
	noteNameFromPath,
	sliceLines,
	spliceLines,
	splitFrontmatterBlock,
	trimNewlinesEnd,
	WIKILINK,
	type Heading
} from '#lib/markdown/extract.ts';
import { outlineOf, SectionError, sectionIn, type OutlineEntry } from '#lib/markdown/sections.ts';
import { noteTargetParts } from '#lib/markdown/render.ts';
import { PAGE_META_VERSION, type PageMeta } from '#lib/markdown/page-meta.ts';
import type { FolderMoveWarnings } from '#lib/notes/folder-move.ts';
import {
	MAX_PATH_LENGTH,
	NoteError,
	ancestorFolders,
	assertNewPath,
	charLength,
	isWithin,
	normalizeFolderPath,
	normalizeNotePath,
	parentFolder,
	personOf,
	siteScope,
	type ErrorText,
	type Scope
} from './scope';

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** The columns of `note` that `noteColumns` leaves out. */
type LeftOut = 'plainText' | 'pageMeta' | 'textWords';
const LEFT_OUT: Record<LeftOut, true> = { plainText: true, pageMeta: true, textWords: true };

/**
 * The columns of `note` that changes read back: all but `plain_text`, which only a search
 * excerpt and the parse's store use, `page_meta`, which only the note page reads (`readNote`
 * with `pageMeta`), and `text_words`, which only a search in a mount uses. Each can grow with
 * the note.
 */
export const noteColumns = Object.fromEntries(
	Object.entries(getTableColumns(note)).filter(([key]) => !(key in LEFT_OUT))
) as Omit<(typeof note)['_']['columns'], LeftOut>;
export type NoteRow = Omit<typeof note.$inferSelect, LeftOut>;

export interface FolderFlags {
	privatePaths: string[];
	protectedPaths: string[];
}

/**
 * Where a read gets a notebook's folder flags from: once per page for a page that reads many
 * notes (`PageReads` in `workspace.ts`). The scope checks stay those of each read.
 */
export interface FlagSource {
	folderFlags(userId: string): Promise<FolderFlags>;
}

export async function folderFlags(userId: string, q: Tx | typeof db = db): Promise<FolderFlags> {
	const rows = await q
		.select({ path: folder.path, isPrivate: folder.isPrivate, isProtected: folder.isProtected })
		.from(folder)
		.where(and(eq(folder.ownerId, userId), or(folder.isPrivate, folder.isProtected)));
	return {
		privatePaths: rows.filter((r) => r.isPrivate).map((r) => r.path),
		protectedPaths: rows.filter((r) => r.isProtected).map((r) => r.path)
	};
}

/** A wikilink target as the stored links are compared: in NFC, in lower case. */
function linkMatchKey(target: string): string {
	return target.normalize('NFC').toLowerCase();
}

/**
 * Notes whose wikilinks include any of the targets `wanted` selects (SQL that yields keys from
 * `linkMatchKey`), ignoring case and Unicode normal form like the link resolver does. The one
 * place that compares stored links, so a move's turn and its rewrite find the same notes.
 */
function linksAnyIn(wanted: SQL): SQL {
	return sql`exists (select 1 from unnest(${note.links}) as l(target) where lower(normalize(l.target, NFC)) in (${wanted}))`;
}

/** Every character that `trim` takes away. The server's \s knows fewer of them. */
const WHITESPACE =
	'\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';

/**
 * Notes with a wikilink to a path under one of the places `roots` of shared folders, in every form
 * `mountAt` reads: with spaces around a name, a slash before the path, or backslashes. It can find a
 * few more, because it compares without any space. `targetLeaving` then says which links are meant.
 */
function linksUnder(roots: string[]): SQL {
	const under = roots.map((root) =>
		startsWith(`${linkMatchKey(root).replace(/\s+/g, '')}/`, sql`l.key`)
	);
	const key = sql`ltrim(translate(lower(normalize(t.target, NFC)), ${`\\${WHITESPACE}`}, '/'), '/')`;
	return sql`exists (select 1 from (select ${key} as key from unnest(${note.links}) as t(target)) as l where ${or(...under)})`;
}

/** Notes whose wikilinks include any of `targets`. */
function linksAny(targets: string[]): SQL {
	return linksAnyIn(
		sql.join(
			targets.map((t) => sql`${linkMatchKey(t)}`),
			sql`, `
		)
	);
}

/**
 * The part of the path the caller may know: the whole path, or for a recipient of a
 * shared folder only what lies below it (the owner's folders above stay unknown).
 */
function shownPath(scope: Scope): SQL {
	return scope.pathBase
		? sql`substr(${note.path}, ${charLength(scope.pathBase) + 2})`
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
	const inProtected = () =>
		new NoteError(
			'read_only',
			(name) => `"${name(path)}" is in a protected folder: agents can read it but not change it`,
			'protected'
		);
	if (!scope.canWrite) {
		const through = scope.through;
		if (through?.caller.canWrite && through.mount.inProtected) throw inProtected();
		throw new NoteError('read_only', 'This connection can only read notes', 'access');
	}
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
			(name) => `"${name(path)}" is protected: agents can read it but not change it`,
			'protected'
		);
	if (flags.protectedPaths.some((p) => isWithin(path, p))) throw inProtected();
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

export function notFound(path: string): NoteError {
	return new NoteError('not_found', (name) => `Note not found: "${name(path)}"`);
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
		.select(noteColumns)
		.from(note)
		.where(and(eq(note.ownerId, scope.userId), eq(note.path, path), isNull(note.deletedAt)))
		.limit(1);
	const [row] = lock ? await query.for('update') : await query;
	if (!row) throw notFound(path);
	return row;
}

/** `loadVisible` with the page metadata, for the note page (`readNote` with `pageMeta`). */
async function loadVisiblePage(scope: Scope, flags: FolderFlags, path: string) {
	if (!canSeePath(scope, flags, path)) throw notFound(path);
	const [row] = await db
		.select({ ...noteColumns, pageMeta: note.pageMeta })
		.from(note)
		.where(and(eq(note.ownerId, scope.userId), eq(note.path, path), isNull(note.deletedAt)))
		.limit(1);
	if (!row) throw notFound(path);
	return row;
}

/**
 * Refuses a path the caller cannot see before the change waits for anything: a wait would tell
 * that the path holds something. The change decides again after its locks, on the access of then.
 * `first` is what the change refuses before it looks for the path.
 */
async function refuseHidden(
	scope: Scope,
	path: string,
	refusal: NoteError,
	first?: () => Promise<void>
): Promise<void> {
	if (!scope.agent && !scope.folderPaths) return;
	const flags = await folderFlags(scope.userId);
	if (canSeePath(scope, flags, path)) return;
	// The caller can have more folders than when its request started, or no access at all.
	if (canSeePath(await scopeNow(db, scope), flags, path)) return;
	await first?.();
	throw refusal;
}

/** The key of the turn at `path` (`turns.ts`): the live note's there, or the path's. */
async function keyAt(ownerId: string, path: string): Promise<string> {
	const [row] = await db
		.select({ id: note.id })
		.from(note)
		.where(and(eq(note.ownerId, ownerId), eq(note.path, path), isNull(note.deletedAt)))
		.limit(1);
	return row ? noteKey(row.id) : newNoteKey(ownerId, path);
}

/**
 * Runs `fn` in the turn of the live note at `path` of `ownerId`, or of the path when it has
 * none yet (`turns.ts`). Inside its transaction `fn` holds what it finds there (`holdAt`).
 */
export function inTurnAt<T>(
	ownerId: string,
	path: string,
	fn: (turn: NoteTurn) => Promise<T>
): Promise<T> {
	return inNotesTurn(async () => [await keyAt(ownerId, path)], fn);
}

/** `db.transaction(fn)` in the turn of the note at `path` (`inTurnAt`). */
export function transactionAt<T>(
	ownerId: string,
	path: string,
	fn: (tx: Tx, turn: NoteTurn) => Promise<T>
): Promise<T> {
	return inTurnAt(ownerId, path, (turn) => db.transaction((tx) => fn(tx, turn)));
}

/**
 * The live note at `path`, with its row locked, and then the scope and the folder marks as the
 * database has them. The caller can lose its access while the change waits for its turn or for
 * the row, so a change decides on this scope, and on nothing it read before. A path the caller
 * cannot see answers as a missing note, so a change never tells that its folder exists.
 */
async function lockNoteAt(tx: Tx, before: Scope, path: string) {
	const [row] = await tx
		.select(noteColumns)
		.from(note)
		.where(and(eq(note.ownerId, before.userId), eq(note.path, path), isNull(note.deletedAt)))
		.for('update');
	const scope = await scopeNow(tx, before);
	const flags = await folderFlags(scope.userId, tx);
	if (!canSeePath(scope, flags, path)) throw notFound(path);
	return { row, scope, flags };
}

/** `lockNoteAt` for a change of a note that exists, which the caller may make. */
async function lockForChange(tx: Tx, before: Scope, path: string, turn?: NoteTurn) {
	const { row, scope, flags } = await lockNoteAt(tx, before, path);
	if (!row) throw notFound(path);
	turn?.hold(noteKey(row.id));
	assertWritable(scope, flags, path, row);
	return { row, scope };
}

/** A change of the note at `path` in its turn: `fn` gets what `lockForChange` gives. */
async function changeNoteAt<T>(
	scope: Scope,
	path: string,
	fn: (tx: Tx, at: { row: NoteRow; scope: Scope }) => Promise<T>
): Promise<T> {
	await refuseHidden(scope, path, notFound(path));
	return transactionAt(scope.userId, path, async (tx, turn) =>
		fn(tx, await lockForChange(tx, scope, path, turn))
	);
}

/**
 * A transaction that holds the lock on the folders of the scope's owner (`inOwnerFolders`).
 * `lockRows` takes the row locks that the change waits for. Then `fn` gets the scope as the
 * database has it (`scopeNow`): the caller can lose its access, or the folder that gives it,
 * while the change waits.
 */
function foldersTransaction<T>(
	scope: Scope,
	mode: 'shared' | 'exclusive',
	fn: (tx: Tx, scope: Scope) => Promise<T>,
	lockRows?: (tx: Tx) => Promise<unknown>
): Promise<T> {
	return inOwnerFolders(scope.userId, mode, async (tx) => {
		await lockRows?.(tx);
		return fn(tx, await scopeNow(tx, scope));
	});
}

/**
 * `foldersTransaction` in the turn of the keys `keys` reads (`inNotesTurn`). It locks first the
 * rows of the folder `tree` with those below it, for a change that takes them, and then the rows
 * of the turn's notes in the order of their ids. Two changes that take the same notes wait one
 * for the other, and never in a circle.
 */
function foldersTransactionIn<T>(
	scope: Scope,
	mode: 'shared' | 'exclusive',
	{ keys, tree }: { keys: () => Promise<string[]>; tree?: string },
	fn: (tx: Tx, scope: Scope, turn: NoteTurn) => Promise<T>
): Promise<T> {
	return inNotesTurn(keys, (turn) =>
		foldersTransaction(
			scope,
			mode,
			(tx, now) => fn(tx, now, turn),
			async (tx) => {
				if (tree !== undefined) await lockTree(tx, scope.userId, tree);
				if (turn.noteIds.length === 0) return;
				const ids = sql`select jsonb_array_elements_text(${JSON.stringify(turn.noteIds)}::jsonb)::uuid`;
				await tx
					.select({ id: note.id })
					.from(note)
					.where(sql`${note.id} in (${ids})`)
					.orderBy(asc(note.id))
					.for('update');
			}
		)
	);
}

/** Holds in `turn` the note a transaction found at `path`, or the path when it found none. */
export function holdAt(
	turn: NoteTurn,
	ownerId: string,
	path: string,
	row: { id: string } | undefined
): void {
	turn.hold(row ? noteKey(row.id) : newNoteKey(ownerId, path));
}

/**
 * Whether a move can rewrite links by the bare name. Inside a share bare names stay: they resolve
 * for the owner among notes the actor cannot see. A team space hides nothing from its members.
 */
function rewritesBareNames(scope: Scope): boolean {
	return scope.pathBase === undefined || scope.teamSpace !== undefined;
}

/** The keys of the notes in a folder and its sub-folders: the live ones, or the recycle bin's. */
async function keysWithin(ownerId: string, path: string, at: 'live' | 'bin'): Promise<string[]> {
	const state = at === 'live' ? isNull(note.deletedAt) : isNotNull(note.deletedAt);
	const rows = await db
		.select({ id: note.id })
		.from(note)
		.where(and(eq(note.ownerId, ownerId), state, startsWith(`${path}/`)));
	return rows.map((r) => noteKey(r.id));
}

/**
 * The keys of the turn of a move: the live notes `moved` selects, and the notes the caller sees
 * whose stored links may name one of them, read without a lock before the move's transaction,
 * matching links as the move does (`linksAnyIn`), for the access the caller has now (`scopeNow`),
 * which the transaction decides on. `bareNames` as in `moveInTx`: a change of a note
 * that links only by the bare name never waits for a folder rename, which leaves it alone.
 */
async function moveKeys(before: Scope, moved: SQL, bareNames: boolean): Promise<string[]> {
	const scope = await scopeNow(db, before);
	const rows = await db
		.select({ id: note.id, path: note.path })
		.from(note)
		.where(and(eq(note.ownerId, scope.userId), isNull(note.deletedAt), moved));
	const targets = rows.flatMap((r) => {
		const name = noteNameFromPath(r.path);
		return bareNames && rewritesBareNames(scope)
			? [...linkTargetsFor(r.path), `${name}.md`]
			: linkTargetsFor(r.path).filter((t) => t !== name);
	});
	const wanted = JSON.stringify([...new Set(targets.map(linkMatchKey))]);
	const linking = rows.length
		? await db
				.select({ id: note.id })
				.from(note)
				.where(
					and(
						visibleWhere(scope, await folderFlags(scope.userId)),
						linksAnyIn(sql`select jsonb_array_elements_text(${wanted}::jsonb)`)
					)
				)
		: [];
	return [...rows, ...linking].map((r) => noteKey(r.id));
}

export type { NoteMeta } from '#lib/server/render/note-parse.ts';

/**
 * The metadata columns a change of text sets inside its transaction (decisions 0138, 0146 and
 * 0148). A shipped text comes with its metadata, page metadata and plain text, parsed on the
 * event loop: not pending. Any other text is pending until a parse stores its metadata, page
 * metadata and plain text; the plain text is null until then, and the page metadata stays as it
 * was (the note page does not use it while the note is pending). The front matter and tags stay
 * as they were, or are the ones a link rewrite knows without a parse (`meta`), and the link
 * targets are the ones the wikilink pattern finds in the text (or the rewrite gives), so moves
 * and backlinks find the note before its parse. The write parses the text after its commit
 * (`parseWritten`); the background job parses what is still pending. A write starts the job's
 * count of tries again. A link rewrite of a note that was already pending keeps its tries
 * (`keepTries`), since the links do not change how slow the note is. One of a note that was not
 * pending starts them again, because the tries it holds are those of the fill
 * (`fillStoredValues`), which must not hold back the pending job.
 */
function metaColumns(
	content: string,
	meta: (NoteMeta & { plainText: string }) | Omit<NoteMeta, 'pageMeta'> | null = null,
	keepTries = false
) {
	const tries = keepTries ? {} : { metaAttempts: 0, metaRetryAt: null };
	if (meta && 'plainText' in meta) {
		return { ...meta, metaPending: false, metaAttempts: 0, metaRetryAt: null };
	}
	const known = meta ?? { links: linkTargetsInText(content) };
	return { ...known, plainText: null, metaPending: true, ...tries };
}

/** How long a write waits for the parse of its text before it answers. */
export const WRITE_PARSE_WAIT_MS = 2_000;

/**
 * After a write's commit: parses the text it stored in a worker, at the write priority, and
 * stores the metadata if the note still has that version. The write waits for the parse at most
 * `WRITE_PARSE_WAIT_MS`; past that it answers and the parse goes on. One parse per note waits
 * in the queue: the parse of a newer version takes the place of an older one not started yet,
 * and the parse of an older version that comes later gives way. A parse that is cut leaves the
 * note pending for the background job, and one that ran out of time or failed counts as a try
 * (`countCutParse`); the write has stored its text either way. Never rejects.
 */
export async function parseWritten(
	scope: Scope,
	row: { id: string; path: string; content: string; version: number }
): Promise<void> {
	const parse = parseStored(
		{ ...row, metaPending: true },
		{
			logId: row.id,
			priority: 'write',
			owner: personOf(scope),
			latest: { key: noteKey(row.id), version: row.version },
			targets: true
		}
	)
		.then(async (parsed) => {
			if ('cut' in parsed && countsAsTry(parsed.cut)) await countCutParse(row);
		})
		.catch((err: unknown) => logger.warn({ note: row.id, err }, 'note metadata not stored'));
	let timer: ReturnType<typeof setTimeout> | undefined;
	const waited = new Promise<void>((resolve) => (timer = setTimeout(resolve, WRITE_PARSE_WAIT_MS)));
	try {
		await Promise.race([parse, waited]);
	} finally {
		clearTimeout(timer);
	}
}

/** Shipped starter texts, parsed once on the event loop: they are ours, never a person's. */
const shippedMeta = new Map<string, NoteMeta & { plainText: string }>();

function shippedNoteMeta(path: string, content: string): NoteMeta & { plainText: string } {
	const key = `${path}\0${content}`;
	let meta = shippedMeta.get(key);
	if (!meta) {
		const analysis = analyzeWithPlainText(content, path);
		meta = {
			...metaOf({ ...analysis, targets: noteTargetParts(content, analysis.title) }, content),
			plainText: storable(analysis.plainText)
		};
		shippedMeta.set(key, meta);
	}
	return meta;
}

/** What the outline and section errors ask when a note's parse is cut. */
const TRY_LATER = 'Try again in a few minutes.';

/**
 * The headings of a note, from its parse in a worker, to find a `section` in. A parse that
 * finishes stores the metadata of a pending note. A parse that is cut is an error that says to
 * try again later, and what to do when it fails again.
 */
async function noteHeadings(
	scope: Scope,
	row: Pick<NoteRow, 'id' | 'path' | 'content' | 'version' | 'metaPending'>,
	instead: string,
	priority: 'read' | 'write' = 'read',
	maxWaitMs?: number
): Promise<Heading[]> {
	const parsed = await parseStored(row, {
		logId: row.id,
		priority,
		owner: personOf(scope),
		maxWaitMs
	});
	const a = 'result' in parsed ? parsed.result : null;
	if (!a) {
		throw new NoteError(
			'invalid_request',
			(name) =>
				`The headings of "${name(row.path)}" could not be read now: the server is busy, or the note is too slow or too deeply nested to parse. ${TRY_LATER} If it fails again, ${instead}`
		);
	}
	return a.headings;
}

/**
 * Checks a path a create, move or rename is about to give (`assertNewPath`), against the
 * folders above it that exist already, whose names stay as they are, and against the shares
 * placed in the notebook (`assertNotPlaced`).
 */
async function assertNewPathIn(
	tx: Pick<Tx, 'select'>,
	scope: Scope,
	path: string,
	kind: 'note' | 'folder'
): Promise<void> {
	const above = ancestorFolders(kind === 'note' ? path : `${path}/_`);
	const rows = above.length
		? await tx
				.select({ path: folder.path })
				.from(folder)
				.where(and(eq(folder.ownerId, scope.userId), inArray(folder.path, above)))
		: [];
	assertNewPath(path, kind, new Set(rows.map((r) => r.path)));
	await assertNotPlaced(tx, scope, path, kind);
}

/**
 * Refuses a new path of the notebook that a placed share has taken (`takenByShare`). Under the
 * shared lock on the owner's folders no share gets a place before the commit. Someone else who
 * acts in the notebook gets the answer of a private folder. A person who has the folder around the
 * share can find out from it that something hidden is at that path, and not what it is.
 */
async function assertNotPlaced(
	tx: Pick<Tx, 'select'>,
	scope: Scope,
	path: string,
	kind: 'note' | 'folder'
): Promise<void> {
	const taken = takenByShare(await placedShares(scope.userId, tx), path);
	if (!taken) return;
	if (scope.through) throw kind === 'note' ? notFound(path) : folderNotFound(path);
	throw new NoteError(
		'exists',
		() => `The shared folder "${fixedMountPath(taken.mount)}" already has this place`
	);
}

/**
 * Creates the folder rows above each path that do not exist. Only inside `inOwnerFolders`, so
 * that no folder delete or rename takes a row away between this and the commit.
 */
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
			(name) => `"${name(row.path)}" is another note now. Read it again before editing.`
		);
	}
	if (expected !== undefined && expected !== row.version) {
		throw new NoteError(
			'conflict',
			(name) =>
				`"${name(row.path)}" changed since version ${expected} (now version ${row.version}). Read it again before editing.`
		);
	}
}

/**
 * What a page on the site showed when its form changes it, so that an old page never changes what
 * came to its path since: another note or folder there answers as one that is gone.
 */
export interface Shown {
	/** The id of the note or folder. */
	expectedId?: string;
}

/** The same for what is new in a folder: the id of that folder, none at the top. */
export interface ShownParent {
	expectedParentId?: string;
}

/** Refuses a new note or folder when another folder is above its path now, or none. */
async function assertParentIn(tx: Tx, ownerId: string, path: string, expectedId?: string) {
	const parent = parentFolder(path);
	if (expectedId === undefined || parent === '') return;
	const [row] = await tx
		.select({ id: folder.id })
		.from(folder)
		.where(and(eq(folder.ownerId, ownerId), eq(folder.path, parent)));
	if (row?.id !== expectedId) throw folderNotFound(parent);
}

/** Refuses content above the note cap, on every path that stores a note's text. */
export function assertNoteSize(content: string): void {
	const bytes = Buffer.byteLength(content, 'utf8');
	if (bytes > MAX_NOTE_BYTES) {
		throw new NoteError(
			'too_large',
			() =>
				`A note can hold at most ${MAX_NOTE_KB} KB of text; this one would have ${Math.ceil(bytes / 1024)} KB. Split it into several notes.`
		);
	}
}

function isUniqueViolation(err: unknown): boolean {
	const cause = (err as { cause?: { code?: string } })?.cause;
	return (err as { code?: string })?.code === '23505' || cause?.code === '23505';
}

/**
 * Stores `content` as the note's new version, with its metadata pending (`metaColumns`). A link
 * rewrite passes `rewrite`: the metadata it knows without a parse, or null, and a note that was
 * pending keeps the background job's count of tries. Nothing here waits for a worker: the caller parses after
 * its commit.
 */
export async function updateContent(
	tx: Tx,
	scope: Scope,
	row: NoteRow,
	content: string,
	kind: 'update' | 'restore' = 'update',
	rewrite?: { meta: Omit<NoteMeta, 'pageMeta'> | null }
): Promise<NoteRow> {
	assertNoteSize(content);
	// Only a change that makes the note longer can meet the storage cap.
	const added = Buffer.byteLength(content, 'utf8') - Buffer.byteLength(row.content, 'utf8');
	await assertCanStore(row.ownerId, added, tx);
	const [updated] = await tx
		.update(note)
		.set({
			content,
			...metaColumns(content, rewrite?.meta, rewrite !== undefined && row.metaPending),
			version: row.version + 1,
			updatedAt: new Date()
		})
		.where(eq(note.id, row.id))
		.returning(noteColumns);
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
	/** The stored metadata waits for a parse (decision 0138). */
	metaPending: boolean;
	/** The background job's count of cut parses of this text. */
	metaAttempts: number;
	/**
	 * What the last parse of this text stored, the page metadata included (decision 0146), for a
	 * read with `pageMeta`; null while the note is pending, before its first parse with page
	 * metadata, and for a `section` or an `outline`.
	 */
	stored: NoteMeta | null;
	/**
	 * For a read with `pageMeta`: the front matter, tags and link targets stored with the note
	 * now, pending or not, and the page metadata of its last parse with it, of the current
	 * version (null otherwise), possibly of an earlier text. Null for other reads.
	 */
	kept: KeptMeta | null;
	section?: string;
	/** Each heading with the `section` value that chooses it alone (null when none can). */
	outline?: OutlineEntry[];
}

export async function readNote(
	scope: Scope,
	rawPath: string,
	opts: { section?: string; outline?: boolean; pageMeta?: boolean; flags?: FlagSource } = {}
): Promise<ReadResult> {
	const path = normalizeNotePath(rawPath);
	const flags = await (opts.flags?.folderFlags(scope.userId) ?? folderFlags(scope.userId));
	const pageRow =
		opts.pageMeta && !opts.outline && !opts.section
			? await loadVisiblePage(scope, flags, path)
			: null;
	const row = pageRow ?? (await loadVisible(scope, flags, path));
	const base = {
		id: row.id,
		path: row.path,
		version: row.version,
		updatedAt: row.updatedAt,
		isProtected: row.isProtected,
		metaPending: row.metaPending,
		metaAttempts: row.metaAttempts,
		stored: null,
		kept: null
	};
	if (opts.outline) {
		const headings = await noteHeadings(scope, row, 'read the whole note instead.');
		return { ...base, content: '', outline: outlineOf(headings) };
	}
	if (opts.section) {
		const headings = await noteHeadings(scope, row, 'read the whole note instead.');
		const h = sectionOrThrow(headings, opts.section);
		return { ...base, section: h.text, content: sliceLines(row.content, h.line, h.endLine) };
	}
	return {
		...base,
		content: row.content,
		stored: pageRow ? storedMeta(pageRow) : null,
		kept: pageRow ? keptMeta(pageRow) : null
	};
}

/** What a row holds of its metadata now, without a parse (`ReadResult.kept`). */
function keptMeta(row: NoteRow & { pageMeta: PageMeta | null }): KeptMeta {
	const { frontmatter, tags, links, pageMeta } = row;
	return {
		frontmatter,
		tags,
		links,
		pageMeta: pageMeta?.version === PAGE_META_VERSION ? pageMeta : null
	};
}

/**
 * The stored metadata of a row, when it has the page metadata and that metadata is of the
 * current version and comes from its text: a write of an earlier release stores the rest and
 * leaves the page metadata as it was. It hashes the text, so only the reads that use it ask
 * for it.
 */
function storedMeta(row: NoteRow & { pageMeta: PageMeta | null }): NoteMeta | null {
	const { pageMeta } = row;
	// A value of another version, or of another text, counts as missing.
	if (row.metaPending || pageMeta?.version !== PAGE_META_VERSION) return null;
	if (pageMeta.text !== textHash(row.content)) return null;
	return { frontmatter: row.frontmatter, tags: row.tags, links: row.links, pageMeta };
}

function sectionOrThrow(headings: Heading[], heading: string): Heading {
	try {
		return sectionIn(headings, heading);
	} catch (err) {
		if (err instanceof SectionError) throw new NoteError('invalid_request', () => err.message);
		throw err;
	}
}

export interface ListFilters {
	folder?: string;
	/** Only the notes in `folder` itself, and none of its sub-folders. */
	direct?: boolean;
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
		if (f) conds.push(filters.direct ? directlyIn(f) : startsWith(`${f}/`));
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

/** The times of a note the sidebar's tree can be in the order of. */
export type NoteTime = 'updatedAt' | 'createdAt';

/** A note in the sidebar's tree: its path and, when asked for, one of its times. */
export interface NotePath {
	path: string;
	time?: Date;
}

/** Every visible note's path, with no cap, for the sidebar's tree. */
export async function listNotePaths(
	scope: Scope,
	options: { time?: NoteTime } = {}
): Promise<NotePath[]> {
	const flags = await folderFlags(scope.userId);
	return db
		.select({ path: note.path, ...(options.time && { time: note[options.time] }) })
		.from(note)
		.where(visibleWhere(scope, flags))
		.orderBy(asc(note.path));
}

export interface NoteWithContent {
	id: string;
	path: string;
	content: string;
	updatedAt: Date;
	version: number;
	/** The front matter and tags the last write stored, so a reader never parses the note. */
	frontmatter: Record<string, unknown>;
	tags: string[];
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
			id: note.id,
			path: note.path,
			content: note.content,
			updatedAt: note.updatedAt,
			version: note.version,
			frontmatter: note.frontmatter,
			tags: note.tags
		})
		.from(note)
		.where(and(...conds))
		.orderBy(desc(note.updatedAt))
		.limit(Math.min(Math.max(filter.limit ?? 200, 1), 1000));
	return filter.playbooks ? rows.filter((r) => isPlaybookPath(r.path)) : rows;
}

/** A note directly in a folder, with the front matter and tags the last write stored. */
export type DirectNote = Pick<NoteWithContent, 'path' | 'updatedAt' | 'frontmatter' | 'tags'>;

/** All the visible notes directly inside a folder (not its sub-folders), by path. */
export async function notesDirectlyIn(scope: Scope, rawFolder: string): Promise<DirectNote[]> {
	const f = normalizeFolderPath(rawFolder);
	if (!f) return [];
	const flags = await folderFlags(scope.userId);
	return db
		.select({
			path: note.path,
			updatedAt: note.updatedAt,
			frontmatter: note.frontmatter,
			tags: note.tags
		})
		.from(note)
		.where(and(visibleWhere(scope, flags), directlyIn(f)))
		.orderBy(asc(note.path));
}

/** The notes in a folder and not in its sub-folders. */
function directlyIn(folder: string): SQL {
	return and(
		startsWith(`${folder}/`),
		sql`strpos(substr(${note.path}, ${charLength(folder) + 2}), '/') = 0`
	)!;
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
	/**
	 * The note could not be parsed now: `headings` is empty, and `frontmatter`, `tags` and
	 * `links` are the ones an earlier write stored, possibly out of date or empty. Asking again
	 * later may give them.
	 */
	metadataPending: boolean;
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
 * The wikilink targets in a note's text, each once, found the way `rewriteLinks` finds them:
 * the stored links of a note whose metadata is pending. Unlike the parse it also counts a link
 * inside code, which the rewrite changes too.
 */
function linkTargetsInText(content: string): string[] {
	const targets = Array.from(content.matchAll(WIKILINK), (m) => {
		// `[[a\|b]]` in a table: the parse reads the target `a` (`rewriteLinks`).
		const escaped = m[3] !== undefined && m[2] === undefined && m[1].endsWith('\\');
		return (escaped ? m[1].slice(0, -1) : m[1]).trim();
	});
	return [...new Set(targets)];
}

/**
 * The note each wikilink target points to, among the notes the scope can open (`linkResolver`
 * decides between them). A target whose note the scope cannot open maps to null, like a
 * target with no note at all. Only the notes the targets can name are read.
 */
export async function resolveLinkTargets(
	scope: Scope,
	targets: string[],
	q: Tx | typeof db = db,
	source?: FlagSource
): Promise<Map<string, string | null>> {
	const keys = [...new Set(targets.map(linkKey).filter(Boolean))];
	const resolved = new Map<string, string | null>();
	if (keys.length === 0) {
		for (const t of targets) resolved.set(t, null);
		return resolved;
	}
	const flags = await (source?.folderFlags(scope.userId) ?? folderFlags(scope.userId, q));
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
	q: Tx | typeof db = db,
	source?: FlagSource
): Promise<MovedTarget[]> {
	const wanted = [...new Set(targets)].filter((t) => linkKey(t));
	if (wanted.length === 0 || !hasMovedLinkNotices(scope)) return [];
	const keys = [...new Set(wanted.map(linkKey))];
	const flags = await (source?.folderFlags(scope.userId) ?? folderFlags(scope.userId, q));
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
	return moved.reduce(
		(text, m) => rewriteLinks(text, m.from, m.to, fixOptions(m, bareOpens)),
		content
	);
}

function fixOptions(m: MovedTarget, bareOpens: Set<string>): LinkRewrite {
	return { bareName: !linkKey(m.target).includes('/'), bareAsPath: !bareOpens.has(m.to) };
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
	const result = await changeNoteAt(scope, path, async (tx, { row, scope }) => {
		// The stored link targets, the ones a move searches: a pending note's are the targets the
		// wikilink pattern finds in its text, which the rewrite reads the same way.
		// A target that names a mount is not a path of this notebook.
		const mounts =
			scope.through || !row.links.some(canBeMounted) ? [] : await mountsForScope(scope, tx);
		const plain = row.links.filter((t) => !namesMount(mounts, t));
		const resolved = await resolveLinkTargets(scope, plain, tx);
		const moved = await movedLinkTargets(
			scope,
			plain.filter((t) => resolved.get(t) === null),
			tx
		);
		const bare = moved.filter((m) => !linkKey(m.target).includes('/')).map((m) => m.to);
		const bareOpens = await bareNameOpens(scope, bare, tx);
		const content = fixMovedLinks(row.content, moved, bareOpens);
		if (content === row.content) return { path, fixed: 0, version: row.version, row: null };
		const meta = rewriteMeta(row, content, (stored) =>
			moved.reduce(
				(list, m) => rewriteLinkTargets(list, m.from, m.to, fixOptions(m, bareOpens)),
				stored
			)
		);
		const updated = await updateContent(tx, scope, row, content, 'update', { meta });
		return { path, fixed: moved.length, version: updated.version, row: updated };
	});
	if (result.row?.metaPending) await parseWritten(scope, result.row);
	return { path: result.path, fixed: result.fixed, version: result.version };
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
	// The note's own metadata from its parse now, stored when it was pending; when that parse is
	// cut, what the last write stored and no headings, marked pending.
	const parsed = await parseStored(row, { logId: row.id, owner: personOf(scope) });
	const a = 'result' in parsed ? parsed.result : null;
	const { frontmatter, tags, links } = a ? metaOf(a, row.content) : row;
	return {
		path: row.path,
		version: row.version,
		frontmatter,
		tags,
		links,
		backlinks: backlinks.map((b) => b.path).filter((p) => p !== row.path),
		headings: (a?.headings ?? []).map(({ depth, text, line }) => ({ depth, text, line })),
		metadataPending: !a,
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
		throw new NoteError(
			'invalid_request',
			() => `Search text is at most ${MAX_SEARCH_CHARS} characters`
		);
	}
	const flags = await folderFlags(scope.userId);
	const tsq = sql`websearch_to_tsquery('simple', ${q})`;
	const path = shownPath(scope);
	const from = db
		.select({
			path: note.path,
			plainText: note.plainText,
			// The markdown only when the plain text is not stored yet.
			content: sql<string | null>`case when ${note.plainText} is null then ${note.content} end`,
			frontmatter: note.frontmatter
		})
		.from(note)
		.$dynamic();
	// In a mount, the words of the path the person sees and of the text, instead of the column.
	// `offset 0` keeps PostgreSQL from computing them twice for a note, in the filter and the order.
	let words = sql`${note.search}`;
	if (scope.pathBase) {
		const stored = { content: sql`${note.content}`, textWords: sql`${note.textWords}` };
		from.crossJoinLateral(sql`(select ${mountWords(path, stored)} as words offset 0) as mounted`);
		words = sql`mounted.words`;
	}
	const rows = await from
		.where(
			and(
				visibleWhere(scope, flags),
				or(sql`${words} @@ ${tsq}`, sql`${path} ilike ${`%${escapeLike(q)}%`}`)
			)
		)
		.orderBy(desc(sql`ts_rank(${words}, ${tsq})`), asc(path))
		.limit(Math.min(Math.max(limit, 1), 100));
	if (rows.length === 0) return [];
	// The excerpt comes from the note as a person reads it (no front matter, no markdown
	// symbols), as the parse of its last write stored it; PostgreSQL picks the fragments and
	// marks the matches, as the search matched. A search parses nothing (decision 0148): a note
	// whose plain text is not stored yet gives its markdown after the front matter. Its `*` stay,
	// and `excerptLine` escapes them.
	const texts = rows.map((r) => r.plainText ?? unparsedExcerptText(r.content ?? ''));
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
	/** The size of the stored text, in bytes of UTF-8. */
	bytes: number;
}

export async function writeNote(
	before: Scope,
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
	} & ShownParent = {}
): Promise<WriteResult> {
	const path = normalizeNotePath(rawPath);
	assertNoteSize(content);
	const bytes = Buffer.byteLength(content, 'utf8');
	await refuseHidden(before, path, notFound(path));
	try {
		// The text is stored with its metadata pending, in the note's turn, then parsed after the
		// commit and the turn, so no database connection waits for a worker and a refused write
		// parses nothing.
		const write = async (tx: Tx, turn: NoteTurn) => {
			const { row: existing, scope, flags } = await lockNoteAt(tx, before, path);
			holdAt(turn, scope.userId, path, existing);
			assertWritable(scope, flags, path, existing);
			if (existing) {
				checkVersion(existing, opts.expectedVersion, opts.expectedId);
				const updated = await updateContent(tx, scope, existing, content);
				return { path, version: updated.version, created: false, bytes, row: updated };
			}
			if (
				(opts.expectedVersion !== undefined && opts.expectedVersion !== 0) ||
				opts.expectedId !== undefined
			)
				throw notFound(path);
			await assertParentIn(tx, scope.userId, path, opts.expectedParentId);
			await assertNewPathIn(tx, scope, path, 'note');
			const demo = Boolean(opts.demo) && !scope.agent;
			const template = (Boolean(opts.template) && !scope.agent) || demo;
			if (!template) await assertCanCreateNote(scope.userId, tx);
			// Starter-vault notes count toward the storage cap like any other note.
			await assertCanStore(scope.userId, bytes, tx, { create: true });
			await ensureFolders(tx, scope.userId, path);
			const [created] = await tx
				.insert(note)
				.values({
					ownerId: scope.userId,
					path,
					content,
					isTemplate: template,
					isDemo: demo,
					// No front matter or tags until the parse.
					...metaColumns(content)
				})
				.returning(noteColumns);
			await recordVersion(tx, scope, created, 'create');
			return { path, version: created.version, created: true, bytes, row: created };
		};
		// A new note needs the lock on the owner's folders. A change of a note that exists does not;
		// when that note is gone by the transaction, the turn starts again as that of a new note.
		const { row, ...result } = await inTurnAt(before.userId, path, (turn) =>
			turn.allows(newNoteKey(before.userId, path))
				? inOwnerFolders(before.userId, 'shared', (tx) => write(tx, turn))
				: db.transaction((tx) => write(tx, turn))
		);
		await parseWritten(before, row);
		if (result.created) {
			afterNoteCreated(before.userId).catch((err: unknown) =>
				logger.warn({ err }, 'plan emails not checked')
			);
		}
		return result;
	} catch (err) {
		if (err instanceof LimitError) await recordRefusedCreate(before.userId);
		if (isUniqueViolation(err))
			throw new NoteError(
				'conflict',
				(name) => `"${name(path)}" was created at the same time. Try again.`
			);
		throw err;
	}
}

/**
 * Creates starter notes on the site (a starter vault, or the Demo folder with `demo`) in one
 * transaction, with the rules `writeNote` applies to a new template note there: a version
 * each, the storage cap and no note limit. The notes are shipped texts only: their metadata is
 * parsed once on the event loop (`shippedNoteMeta`), never through the workers. A path that has
 * a note keeps it, and one that a placed share has taken gets none. The storage cap stops at the first note that does not fit, keeping those
 * before it. The notes get timestamps in their order, so the last one leads the recent notes.
 * Returns the paths created.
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
	const parsed = wanted.map((n) => ({ ...n, meta: shippedNoteMeta(n.path, n.content) }));
	// Only new notes, so the turns of the paths; a path that has a note keeps it.
	const keys = () => Promise.resolve(wanted.map((n) => newNoteKey(userId, n.path)));
	const result = await foldersTransactionIn(scope, 'shared', { keys }, async (tx) => {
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
			.orderBy(asc(note.id))
			.for('update');
		// After the wait for those rows.
		await scopeNow(tx, scope);
		const taken = new Set(existing.map((r) => r.path));
		const placed = await placedShares(userId, tx);
		for (const n of parsed) if (takenByShare(placed, n.path)) taken.add(n.path);
		const use = await storageUse(userId, tx);
		const fitting: typeof parsed = [];
		let storageFull = false;
		for (const n of parsed) {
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
						...metaColumns(n.content, n.meta)
					};
				})
			)
			// A note created at the same moment keeps its place, as a conflict does in `writeNote`.
			.onConflictDoNothing()
			.returning(noteColumns);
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

/**
 * The note's text after the edit. An edit with a `section` needs the note's `headings`, from
 * its parse (`noteHeadings`).
 */
export function applyEdit(current: string, input: EditInput, headings?: Heading[]): string {
	const { operation, content } = input;
	const section = (value: string): Heading => {
		if (!headings) throw new Error('applyEdit needs the headings to find a section');
		return sectionOrThrow(headings, value);
	};
	if (operation === 'replace' && input.oldText !== undefined) {
		const region = input.section ? section(input.section) : null;
		const text = region ? sliceLines(current, region.line, region.endLine) : current;
		const count = text.split(input.oldText).length - 1;
		if (input.oldText === '' || count === 0) {
			throw new NoteError('invalid_request', 'old_text was not found in the note');
		}
		if (count > 1)
			throw new NoteError(
				'invalid_request',
				() => `old_text matches ${count} times; it must match exactly once`
			);
		const replaced = text.replace(input.oldText, () => content);
		return region ? spliceLines(current, region.line, region.endLine, replaced) : replaced;
	}
	if (input.section) {
		const h = section(input.section);
		if (operation === 'replace') {
			const headingLine = sliceLines(current, h.line, h.line);
			return spliceLines(
				current,
				h.line,
				h.endLine,
				`${headingLine}\n${trimNewlinesEnd(content)}\n`
			);
		}
		if (operation === 'prepend') {
			const headingLine = sliceLines(current, h.line, h.line);
			return spliceLines(current, h.line, h.line, `${headingLine}\n${trimNewlinesEnd(content)}`);
		}
		const sectionText = trimNewlinesEnd(sliceLines(current, h.line, h.endLine));
		return spliceLines(current, h.line, h.endLine, `${sectionText}\n${trimNewlinesEnd(content)}\n`);
	}
	if (operation === 'replace') {
		throw new NoteError('invalid_request', 'replace needs old_text, or a section to replace');
	}
	if (operation === 'prepend') {
		const { frontmatterBlock, body } = splitFrontmatterBlock(current);
		const block =
			frontmatterBlock && !frontmatterBlock.endsWith('\n')
				? `${frontmatterBlock}\n`
				: frontmatterBlock;
		return `${block}${trimNewlinesEnd(content)}\n${body}`;
	}
	const sep = current === '' || current.endsWith('\n') ? '' : '\n';
	return `${current}${sep}${content}`;
}

/**
 * How many times a section edit starts again when another change came between the parse of the
 * note's headings and its transaction: a change from another process, since the changes of
 * this process wait for the edit's turn.
 */
const SECTION_EDIT_ATTEMPTS = 5;

/**
 * An edit. It reads, changes and stores the note in one transaction that locks the row, in the
 * note's turn (`turns.ts`), so parallel edits of a note take turns, as any write does; the parse
 * comes after the commit (`parseWritten`). A section edit needs the note's headings first, from
 * a parse before its transaction, all in its turn: no other change of the note in this process
 * comes between them, and one from another process makes it read and parse the note again.
 */
export async function editNote(
	scope: Scope,
	rawPath: string,
	input: EditInput
): Promise<WriteResult> {
	const path = normalizeNotePath(rawPath);
	await refuseHidden(scope, path, notFound(path));
	const done = await inTurnAt(scope.userId, path, (turn) =>
		input.section ? editSection(scope, path, input, turn) : storeEdit(scope, path, input, turn)
	);
	if (!done) throw new Error('an edit without a section always stores');
	await parseWritten(scope, done.row);
	return done.result;
}

/**
 * The edit of a section takes at most `TURN_WAIT_MS` of parse time in its turn: the first
 * parse waits for a worker as a write does, a retry only as long as a page view does, and no
 * parse starts that could end after the turn's time.
 */
async function editSection(before: Scope, path: string, input: EditInput, turn: NoteTurn) {
	const started = performance.now();
	for (let attempt = 1; ; attempt++) {
		// After the wait for the turn. `storeEdit` reads it after the parse.
		const scope = await scopeNow(db, before);
		const flags = await folderFlags(scope.userId);
		const read = await loadVisible(scope, flags, path);
		turn.hold(noteKey(read.id));
		assertWritable(scope, flags, path, read);
		checkVersion(read, input.expectedVersion);
		const room = TURN_WAIT_MS - (performance.now() - started) - parseLimits.timeLimitMs;
		if (attempt > 1 && room <= 0) throw keptChanging(path);
		const headings = await noteHeadings(
			scope,
			read,
			'edit it with old_text and no section, or write the whole note.',
			'write',
			Math.min(parseLimits.maxWaitMs[attempt === 1 ? 'write' : 'read'], room)
		);
		const done = await storeEdit(scope, path, input, turn, {
			headings,
			id: read.id,
			version: read.version
		});
		if (done) return done;
		if (attempt === SECTION_EDIT_ATTEMPTS) throw keptChanging(path);
	}
}

function keptChanging(path: string): NoteError {
	return new NoteError(
		'conflict',
		(name) => `"${name(path)}" kept changing during the edit. Try again.`
	);
}

/**
 * The edit's transaction, in the note's `turn`. With `parsed`, the headings of the note
 * `parsed.id` at `parsed.version`: when the note is another one or has another version now, it
 * stores nothing and returns null.
 */
async function storeEdit(
	before: Scope,
	path: string,
	input: EditInput,
	turn: NoteTurn,
	parsed?: { headings: Heading[]; id: string; version: number }
): Promise<{ result: WriteResult; row: NoteRow } | null> {
	return db.transaction(async (tx) => {
		const { row, scope } = await lockForChange(tx, before, path, turn);
		checkVersion(row, input.expectedVersion);
		if (parsed && (row.id !== parsed.id || row.version !== parsed.version)) return null;
		const content = applyEdit(row.content, input, parsed?.headings);
		const updated = await updateContent(tx, scope, row, content);
		const bytes = Buffer.byteLength(content, 'utf8');
		return { result: { path, version: updated.version, created: false, bytes }, row: updated };
	});
}

export async function deleteNote(
	scope: Scope,
	rawPath: string,
	opts: { expectedVersion?: number } & Shown = {}
): Promise<{ path: string }> {
	const path = normalizeNotePath(rawPath);
	return changeNoteAt(scope, path, async (tx, { row, scope }) => {
		if (opts.expectedId !== undefined && opts.expectedId !== row.id) throw notFound(path);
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
		.returning(noteColumns);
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
	opts: LinkRewrite = { bareName: true }
): string {
	return rewriteTargets(content, movedTarget(oldPath, newPath, opts));
}

/** The new target of a link target, or null for a link that stays. */
type TargetMove = (target: string) => string | null;

/** Gives each wikilink of `content` the target `move` gives it, with its heading and alias. */
function rewriteTargets(content: string, move: TargetMove): string {
	return content.replace(WIKILINK, (whole, written: string, heading?: string, alias?: string) => {
		// A bar written `\|` before an alias (as a table needs it) is a `|` to the parse.
		const escaped = alias !== undefined && (heading ?? written).endsWith('\\');
		const target = escaped && heading === undefined ? written.slice(0, -1) : written;
		const replacement = move(target);
		if (replacement === null) return whole;
		const bar = escaped ? '\\|' : '|';
		const head = heading === undefined ? '' : `#${escaped ? heading.slice(0, -1) : heading}`;
		return `[[${replacement}${head}${alias !== undefined ? `${bar}${alias}` : ''}]]`;
	});
}

interface LinkRewrite {
	bareName: boolean;
	bareAsPath?: boolean;
}

/** The new target of a link target that names `oldPath`, or null for a link that stays. */
function movedTarget(oldPath: string, newPath: string, opts: LinkRewrite): TargetMove {
	const oldKey = linkKey(oldPath);
	const oldName = linkKey(noteNameFromPath(oldPath));
	const newName = noteNameFromPath(newPath);
	const newNoExt = newPath.replace(/\.md$/i, '');
	return (target) => {
		// Matched like `linkResolver` matches; a `.md` the person wrote stays.
		const key = linkKey(target);
		const ext = /\.md\s*$/i.test(target) ? '.md' : '';
		if (key === oldKey) return `${newNoExt}${ext}`;
		if (opts.bareName && key === oldName && !key.includes('/')) {
			return `${opts.bareAsPath ? newNoExt : newName}${ext}`;
		}
		return null;
	};
}

/** The paths of a placed share in the folder that holds it, by its name and by each earlier one. */
const placePaths = (s: PlacedShare): string[] => [
	siteMountPath(s),
	...s.former.map((o) => siteMountPath({ mount: o.name, place: o.place }))
];

/**
 * Gives a link by the place of one of the shares `leaving` the fixed form. No link is ever written
 * with the path of a place: other people who read the note do not have that folder, and its name is
 * not for them. A target is read as a click on it is (`resolveLinks`): a path in one of the shares
 * `placed` first, then a note of the person's own (`opensOwn`), then the share in any case.
 */
function targetLeaving(
	leaving: PlacedShare[],
	placed: PlacedShare[],
	opensOwn: (target: string) => boolean
): TargetMove {
	const mounts = placed.map((s) => ({ ...s, old: s.former }));
	const ids = new Set(leaving.map((s) => s.shareId));
	return (target) => {
		if (isFixedMountPath(target)) return null;
		const at =
			mountAt(mounts, target) ??
			(opensOwn(target) ? null : mountAt(mounts, target, { anyCase: true }));
		if (!at?.inside || !ids.has(at.mount.shareId)) return null;
		return fixedMountPath(at.mount.mount, at.inside);
	};
}

/**
 * The shares whose place the caller sees. A connection that does not see the folder around a share
 * could write links with guesses of that place: the one that changes would tell it the path.
 */
const atSeenPlaces = (scope: Scope, flags: FolderFlags, placed: PlacedShare[]): PlacedShare[] =>
	placed.filter((s) => canSeePath(scope, flags, folderProbe(s.place)));

/**
 * Writes the links by the place that the shares `lost` lose (`targetLeaving`), in the notes of
 * the notebook the caller can change, before the notes of that notebook move or go. `placed` are all
 * the shares that had a place. A place that the caller does not see changes no link (`atSeenPlaces`).
 * The notes of the shares themselves stay as they are. The turn holds the notes `linksUnder` finds.
 * Returns the paths of the notes it changed.
 *
 * Of the person's own notes only those the caller sees keep a link. An assistant would otherwise
 * find out from a link that stays that a note it may not see is there.
 */
async function followLeaving(
	tx: Tx,
	scope: Scope,
	flags: FolderFlags,
	turn: NoteTurn,
	lost: PlacedShare[],
	placed: PlacedShare[]
): Promise<string[]> {
	const leaving = atSeenPlaces(scope, flags, lost);
	if (leaving.length === 0) return [];
	const linking = await tx
		.select(noteColumns)
		.from(note)
		.where(and(visibleWhere(scope, flags), linksUnder(leaving.flatMap(placePaths))))
		.orderBy(asc(note.id))
		.for('update');
	const targets = new Set(linking.flatMap((row) => row.links));
	for (const row of linking) {
		rewriteTargets(row.content, (target) => {
			targets.add(target);
			return null;
		});
	}
	const move = targetLeaving(leaving, placed, () => false);
	const own = await resolveLinkTargets(
		scope,
		[...targets].filter((t) => move(t) !== null),
		tx
	);
	const moveOthers = targetLeaving(leaving, placed, (t) => Boolean(own.get(t)));
	const changed: string[] = [];
	for (const row of linking) {
		if (!isWritable(scope, flags, row)) continue;
		const content = rewriteTargets(row.content, moveOthers);
		if (content === row.content) continue;
		turn.hold(noteKey(row.id));
		const meta = rewriteMeta(row, content, (links) => [
			...new Set(links.map((t) => moveOthers(t) ?? t))
		]);
		await updateContent(tx, scope, row, content, 'update', { meta });
		changed.push(row.path);
	}
	return changed;
}

/** The keys of the turn of `followLeaving`: the notes the caller sees with a link by those places. */
async function keysLinkingTo(before: Scope, lost: PlacedShare[]): Promise<string[]> {
	if (lost.length === 0) return [];
	const scope = await scopeNow(db, before);
	const flags = await folderFlags(scope.userId);
	const leaving = atSeenPlaces(scope, flags, lost);
	if (leaving.length === 0) return [];
	const rows = await db
		.select({ id: note.id })
		.from(note)
		.where(and(visibleWhere(scope, flags), linksUnder(leaving.flatMap(placePaths))));
	return rows.map((r) => noteKey(r.id));
}

/** The keys of the turn of a change that takes the shares placed in the folder `path` along. */
async function keysOfPlacedIn(scope: Scope, path: string): Promise<string[]> {
	return keysLinkingTo(scope, mountsWithin(await placedShares(scope.userId), path));
}

/**
 * The stored link targets of a note after `rewriteLinks` with the same arguments, each once:
 * a link rewrite inside a transaction stores them at once, while the rest of the note's
 * metadata waits for the background job.
 */
function rewriteLinkTargets(
	targets: string[],
	oldPath: string,
	newPath: string,
	opts: LinkRewrite
): string[] {
	const move = movedTarget(oldPath, newPath, opts);
	return [...new Set(targets.map((t) => move(t) ?? t))];
}

/**
 * The metadata a link rewrite stores without a parse: when the note is not pending and its
 * front matter block is the same, the stored front matter and tags with the stored link
 * targets `rewrite` gives. Null otherwise. Either way the note is pending for its plain text
 * and page metadata (`metaColumns`): a rewritten link can change the title and the targets in
 * ways only a parse sees (decision 0146).
 */
function rewriteMeta(
	row: Pick<NoteRow, 'metaPending' | 'content' | 'frontmatter' | 'tags' | 'links'>,
	content: string,
	rewrite: (targets: string[]) => string[]
): Omit<NoteMeta, 'pageMeta'> | null {
	if (row.metaPending) return null;
	const before = splitFrontmatterBlock(row.content).frontmatterBlock;
	if (splitFrontmatterBlock(content).frontmatterBlock !== before) return null;
	return { frontmatter: row.frontmatter, tags: row.tags, links: rewrite(row.links) };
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
export async function moveNote(
	scope: Scope,
	rawFrom: string,
	rawTo: string,
	{ expectedId }: Shown = {}
): Promise<MoveResult> {
	const from = normalizeNotePath(rawFrom);
	const to = normalizeNotePath(rawTo);
	if (from === to)
		throw new NoteError('invalid_request', 'The new path is the same as the current one');
	// The answers come in the order of the transaction below.
	await refuseHidden(scope, to, notFound(to));
	await refuseHidden(scope, from, notFound(from), () => assertNewPathIn(db, scope, to, 'note'));
	try {
		const keys = () => moveKeys(scope, eq(note.path, from), true);
		return await foldersTransactionIn(scope, 'shared', { keys }, async (tx, scope, turn) => {
			const flags = await folderFlags(scope.userId, tx);
			// A place the caller cannot see answers as missing before its names are judged.
			if (!canSeePath(scope, flags, to)) throw notFound(to);
			await assertNewPathIn(tx, scope, to, 'note');
			return moveInTx(tx, scope, flags, from, to, { bareNames: true, turn, expectedId });
		});
	} catch (err) {
		if (isUniqueViolation(err)) throw noteExists(to);
		throw err;
	}
}

function noteExists(path: string): NoteError {
	return new NoteError('exists', (name) => `A note already exists at "${name(path)}"`);
}

/**
 * The move itself, inside the caller's transaction, which holds the lock on the owner's folders
 * (`inOwnerFolders`), in the `turn` of the notes it changes. With `bareNames` false, links by
 * the bare note name are left alone: the name does not change when its folder is renamed.
 */
async function moveInTx(
	tx: Tx,
	scope: Scope,
	flags: FolderFlags,
	from: string,
	to: string,
	opts: { bareNames: boolean; turn: NoteTurn } & Shown
): Promise<MoveResult> {
	const row = await loadVisible(scope, flags, from, tx, true);
	if (opts.expectedId !== undefined && opts.expectedId !== row.id) throw notFound(from);
	opts.turn.hold(noteKey(row.id));
	assertWritable(scope, flags, from, row);
	if (!canSeePath(scope, flags, to)) throw notFound(to);
	assertWritable(scope, flags, to);
	const [clash] = await tx
		.select({ id: note.id })
		.from(note)
		.where(and(eq(note.ownerId, scope.userId), eq(note.path, to), isNull(note.deletedAt)));
	if (clash) throw noteExists(to);

	await ensureFolders(tx, scope.userId, to);
	const [moved] = await tx
		.update(note)
		.set({ path: to, version: row.version + 1, updatedAt: new Date() })
		.where(eq(note.id, row.id))
		.returning(noteColumns);
	await recordVersion(tx, scope, moved, 'move', from);

	// A bare-name link only points here if no other live note has the same name.
	const oldName = noteNameFromPath(from);
	const bareNames = opts.bareNames && rewritesBareNames(scope);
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
	// The notes whose stored links name the note. A pending note's stored links are the targets
	// the wikilink pattern finds in its text, the ones the rewrite changes (`metaColumns`).
	const linking = targets.length
		? await tx
				.select(noteColumns)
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
		const rewrite = { bareName, bareAsPath };
		const rewritten = rewriteLinks(source.content, from, to, rewrite);
		if (rewritten !== source.content) {
			opts.turn.hold(noteKey(source.id));
			// No parse inside the move: a rewrite that changes the front matter waits for the job.
			const meta = rewriteMeta(source, rewritten, (stored) =>
				rewriteLinkTargets(stored, from, to, rewrite)
			);
			await updateContent(tx, scope, source, rewritten, 'update', { meta });
			updatedLinks.push(source.path);
		}
	}
	return { from, to, version: moved.version, updatedLinks };
}

// ---------------------------------------------------------------- folders

/** Whether the caller may change, move or delete this note. */
export async function canChangeNote(
	scope: Scope,
	rawPath: string,
	source?: FlagSource
): Promise<boolean> {
	const path = normalizeNotePath(rawPath);
	const flags = await (source?.folderFlags(scope.userId) ?? folderFlags(scope.userId));
	return isWritable(scope, flags, await loadVisible(scope, flags, path));
}

function folderNotFound(path: string): NoteError {
	return new NoteError('not_found', (name) => `Folder not found: "${name(path)}"`);
}

function folderExists(path: string): NoteError {
	return new NoteError('exists', (name) => `A folder already exists at "${name(path)}"`);
}

function requiredFolderPath(raw: string): string {
	const path = normalizeFolderPath(raw);
	if (!path) throw new NoteError('invalid_path', 'A folder path is required');
	return path;
}

/** Creates an empty folder and the folders above it. Folders are not notes: no limit applies. */
export async function createFolder(
	scope: Scope,
	rawPath: string,
	{ expectedParentId }: ShownParent = {}
): Promise<{ path: string }> {
	const path = requiredFolderPath(rawPath);
	return foldersTransaction(scope, 'shared', async (tx, scope) => {
		const flags = await folderFlags(scope.userId, tx);
		if (!canSeePath(scope, flags, folderProbe(path))) throw folderNotFound(path);
		await assertParentIn(tx, scope.userId, path, expectedParentId);
		await assertNewPathIn(tx, scope, path, 'folder');
		assertWritable(scope, flags, folderProbe(path));
		const [existing] = await tx
			.select({ id: folder.id })
			.from(folder)
			.where(and(eq(folder.ownerId, scope.userId), eq(folder.path, path)));
		if (existing) throw folderExists(path);
		await ensureFolders(tx, scope.userId, folderProbe(path));
		await recordFolderChange(tx, scope, 'created', path);
		return { path };
	});
}

/** The folder at `path` and every folder below it, locked. */
function lockTree(tx: Tx, ownerId: string, path: string) {
	return tx
		.select()
		.from(folder)
		.where(
			and(
				eq(folder.ownerId, ownerId),
				or(eq(folder.path, path), sql`starts_with(${folder.path}, ${`${path}/`})`)
			)
		)
		.orderBy(asc(folder.path))
		.for('update');
}

/** `lockTree`, or not_found when the caller cannot see the folder, or when it is not `expectedId`. */
async function lockFolderTree(
	tx: Tx,
	scope: Scope,
	flags: FolderFlags,
	path: string,
	{ expectedId }: Shown
) {
	if (!canSeePath(scope, flags, folderProbe(path))) throw folderNotFound(path);
	const rows = await lockTree(tx, scope.userId, path);
	const row = rows.find((r) => r.path === path);
	if (!row || (expectedId !== undefined && expectedId !== row.id)) throw folderNotFound(path);
	return rows;
}

/** The live notes of a folder and its sub-folders, locked. */
async function lockNotesWithin(tx: Tx, userId: string, path: string): Promise<NoteRow[]> {
	return tx
		.select(noteColumns)
		.from(note)
		.where(and(eq(note.ownerId, userId), isNull(note.deletedAt), startsWith(`${path}/`)))
		.orderBy(asc(note.path))
		.for('update');
}

/**
 * Refuses when anything inside the folder would be changed against the caller's rights.
 * For an agent scope (a recipient in a shared folder, a member in a team space) a private
 * sub-folder stays unnamed: the refusal only says that part of the folder cannot change. `placed`
 * are the shares placed in the folder.
 */
function assertTreeWritable(
	scope: Scope,
	flags: FolderFlags,
	folders: (typeof folder.$inferSelect)[],
	notes: NoteRow[],
	placed: PlacedShare[]
): void {
	// Someone else who acts in the notebook does not see the shares its owner placed there.
	if (scope.agent && (folders.some((f) => f.isPrivate) || (scope.through && placed.length > 0))) {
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
	notes: NoteRow[],
	placed: PlacedShare[]
): Promise<void> {
	const [binned] = await tx
		.select({ longest: sql<number | null>`max(char_length(${note.path}))`.mapWith(Number) })
		.from(note)
		.where(and(eq(note.ownerId, userId), isNotNull(note.deletedAt), startsWith(`${from}/`)));
	// Note paths count without their `.md`, as `normalizeNotePath` counts them.
	const longest = Math.max(
		...folders.map((f) => charLength(f.path)),
		...notes.map((n) => charLength(n.path) - 3),
		// The shared folder itself, as `placeShare` counts it: what is in it is its owner's.
		...placed.map((s) => charLength(siteMountPath(s))),
		(binned?.longest ?? 0) - 3
	);
	if (charLength(to) - charLength(from) + longest > MAX_PATH_LENGTH) {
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
	const refuse = (text: ErrorText, reason: 'private_share' | 'share_overlap') =>
		scope.agent
			? new NoteError('read_only', 'Part of this folder cannot be changed', 'hidden')
			: new NoteError('forbidden', text, reason);
	if (flags.privatePaths.some((p) => isWithin(to, p))) {
		throw refuse(() => 'A shared folder cannot go inside a private folder', 'private_share');
	}
	const above = new Set(
		shares.filter((s) => !moving.has(s.folderId) && isWithin(to, s.path)).map((s) => s.email)
	);
	if (inside.some((s) => above.has(s.email))) {
		throw refuse(
			() => 'This folder and the folder it goes into are shared with the same person',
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
 * and protected marks, shares, connection scopes and the shares placed in it follow the folder. Each note moves as
 * `move_note` would move it (a version each, links rewritten where the caller may write),
 * and the folder's notes in the recycle bin follow it, so restoring one brings it back
 * inside the renamed folder. All or nothing. A move to another parent keeps the share rules
 * (`assertMoveKeepsShares`), and no path may grow past the cap. It holds the exclusive lock on
 * the owner's folders, a rename in place too: `createShare` compares folder paths it reads one
 * after the other, and a new note must not stay at the old path without its folder.
 *
 * A folder with a new name takes it to the people it is shared with, once the change is made
 * (`followRenames`).
 */
export async function renameFolder(
	scope: Scope,
	rawFrom: string,
	rawTo: string,
	shown: Shown = {}
): Promise<FolderRenameResult> {
	const from = requiredFolderPath(rawFrom);
	const to = requiredFolderPath(rawTo);
	if (from === to)
		throw new NoteError('invalid_request', 'The new path is the same as the current one');
	if (isWithin(to, from))
		throw new NoteError('invalid_request', 'A folder cannot move inside itself');
	const swap = (p: string) => (isWithin(p, from) ? `${to}${p.slice(from.length)}` : p);
	await refuseHidden(scope, folderProbe(from), folderNotFound(from));
	// The folder's notes in the recycle bin get a new path with it.
	const keys = async () => [
		...(await moveKeys(scope, startsWith(`${from}/`), false)),
		...(await keysOfPlacedIn(scope, from)),
		...(await keysWithin(scope.userId, from, 'bin'))
	];
	const rows = { keys, tree: from };
	let done: { result: FolderRenameResult; renamedId: string | undefined };
	try {
		done = await foldersTransactionIn(scope, 'exclusive', rows, async (tx, scope, turn) => {
			let flags = await folderFlags(scope.userId, tx);
			const folders = await lockFolderTree(tx, scope, flags, from, shown);
			if (!canSeePath(scope, flags, folderProbe(to))) throw folderNotFound(to);
			await assertNewPathIn(tx, scope, to, 'folder');
			assertWritable(scope, flags, folderProbe(from));
			assertWritable(scope, flags, folderProbe(to));
			const [clash] = await tx
				.select({ id: folder.id })
				.from(folder)
				.where(and(eq(folder.ownerId, scope.userId), eq(folder.path, to)));
			if (clash) throw folderExists(to);
			const notes = await lockNotesWithin(tx, scope.userId, from);
			const everyPlaced = await placedShares(scope.userId, tx);
			const placed = mountsWithin(everyPlaced, from);
			assertTreeWritable(scope, flags, folders, notes, placed);
			await assertFitsPathCap(tx, scope.userId, from, to, folders, notes, placed);
			if (placed.some((s) => isInSkillsFolder(folderProbe(swap(s.place))))) throw notAmongSkills();
			if (parentFolder(from) !== parentFolder(to)) {
				await assertMoveKeepsShares(tx, scope, flags, folders, to);
			}

			const updated = new Set(await followLeaving(tx, scope, flags, turn, placed, everyPlaced));
			// Longest paths first, so no row ever takes a path another still holds.
			for (const f of [...folders].reverse()) {
				await tx
					.update(folder)
					.set({ path: swap(f.path), updatedAt: new Date() })
					.where(eq(folder.id, f.id));
			}
			await ensureFolders(tx, scope.userId, folderProbe(to));
			flags = await folderFlags(scope.userId, tx);

			for (const n of notes) {
				const r = await moveInTx(tx, scope, flags, n.path, swap(n.path), {
					bareNames: false,
					turn
				});
				r.updatedLinks.forEach((p) => updated.add(p));
			}
			const binned = await tx
				.update(note)
				.set({ path: sql`${to} || substr(${note.path}, ${charLength(from) + 1})` })
				.where(
					and(eq(note.ownerId, scope.userId), isNotNull(note.deletedAt), startsWith(`${from}/`))
				)
				.returning({ id: note.id });
			for (const n of binned) turn.hold(noteKey(n.id));
			await recordFolderChange(tx, scope, folderPathChange(from, to), to, from);
			const named = folders.find((f) => f.path === from);
			const renamedId = from.split('/').at(-1) === to.split('/').at(-1) ? undefined : named?.id;
			if (renamedId) await markRenamed(tx, renamedId);
			const updatedLinks = [...new Set([...updated].map(swap))].sort();
			return { result: { from, to, moved: notes.length, updatedLinks }, renamedId };
		});
	} catch (err) {
		if (isUniqueViolation(err))
			throw new NoteError('exists', (name) => `A folder or note already exists at "${name(to)}"`);
		throw err;
	}
	if (done.renamedId) await followRenames(done.renamedId);
	return done.result;
}

export interface FolderDeleteResult {
	path: string;
	/** The paths of the notes that went to the recycle bin. */
	deleted: string[];
	/** The paths of the shares placed in the folder that the caller sees: they are at the default place. */
	returned: string[];
}

/**
 * Deletes a folder: every note in it and its sub-folders goes to the recycle bin (a
 * version each, as `delete_note` does), then the folders go. Refused for a folder that
 * is or holds a private, protected or shared folder, whose marks and shares a restored
 * note could not bring back. A share placed in the folder goes back to the default place, and
 * nothing of it is deleted; links to it by its place get the fixed form. With `emptyOnly`, refused too for a
 * folder that holds notes, sub-folders or placed shares, with their count: by then nothing in the
 * folder is hidden from the caller. A connection limited to some folders does not delete one that
 * holds a share it sees only there: the share would leave its reach, as `placeShare` refuses too.
 * It holds the exclusive lock on the owner's folders, so no note or sub-folder comes into the
 * folder between its reads and its commit.
 */
export async function deleteFolder(
	scope: Scope,
	rawPath: string,
	opts: { emptyOnly?: boolean } & Shown = {}
): Promise<FolderDeleteResult> {
	const path = requiredFolderPath(rawPath);
	await refuseHidden(scope, folderProbe(path), folderNotFound(path));
	const keys = async () => [
		...(await keysWithin(scope.userId, path, 'live')),
		...(await keysOfPlacedIn(scope, path))
	];
	const rows = { keys, tree: path };
	return foldersTransactionIn(scope, 'exclusive', rows, async (tx, scope, turn) => {
		const flags = await folderFlags(scope.userId, tx);
		const folders = await lockFolderTree(tx, scope, flags, path, opts);
		assertWritable(scope, flags, folderProbe(path));
		const notes = await lockNotesWithin(tx, scope.userId, path);
		for (const n of notes) turn.hold(noteKey(n.id));
		const everyPlaced = await placedShares(scope.userId, tx);
		const placed = mountsWithin(everyPlaced, path);
		assertTreeWritable(scope, flags, folders, notes, placed);
		const hidden = (text: ErrorText, reason: 'marked' | 'shared') =>
			scope.agent
				? new NoteError('read_only', 'Part of this folder cannot be changed', 'hidden')
				: new NoteError('forbidden', text, reason);
		if (folders.some((f) => f.isPrivate || f.isProtected)) {
			throw hidden(() => 'This folder is or holds a private or protected folder', 'marked');
		}
		const ids = folders.map((f) => f.id);
		const [shared] = await tx
			.select({ id: share.id })
			.from(share)
			.where(inArray(share.folderId, ids))
			.limit(1);
		if (shared) throw hidden(() => 'This folder is or holds a shared folder', 'shared');
		const held = placed.length > 0 ? mountsWithin(await mountsForScope(scope, tx), path) : [];
		const only = held.find((m) => !hasEverywhere(scope, m));
		if (only) {
			throw new NoteError(
				'forbidden',
				(name) =>
					`"${name(path)}" holds "${mountPath(scope, only, only.folderPath)}", a folder other people shared with the user. This connection sees that folder only there, so it cannot delete the folder around it. Nothing was changed. The user can do it on the site.`
			);
		}
		const subfolders = folders.length - 1;
		const shownShares = held.length;
		if (opts.emptyOnly && (notes.length > 0 || subfolders > 0 || shownShares > 0)) {
			const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
			const own = `${count(notes.length, 'note')} and ${count(subfolders, 'sub-folder')}`;
			const holds = shownShares
				? `${own}, and ${count(shownShares, 'folder')} other people shared with the user`
				: own;
			const kept = shownShares
				? ' The shared ones are not deleted: they go back to the top of the notebook.'
				: '';
			throw new NoteError(
				'invalid_request',
				() =>
					`The folder is not empty: it holds ${holds}, counted at every level. Nothing was changed. recursive: true deletes them too, and the notes go to the recycle bin.${kept}`
			);
		}

		// Before the notes go to the bin, so a restored one has links that open.
		const linking = await followLeaving(tx, scope, flags, turn, placed, everyPlaced);
		const now = linking.length > 0 ? await lockNotesWithin(tx, scope.userId, path) : notes;
		for (const n of now) await moveToTrash(tx, scope, n);
		// The record refers to the person's row, which the deletion of their account holds before it
		// takes the shares they declined. These go with the folder, so the record comes first.
		await recordFolderChange(tx, scope, 'deleted', path);
		// The shares placed in these folders lose their place with the rows (`share.parentFolderId`).
		await tx.delete(folder).where(inArray(folder.id, ids));
		return {
			path,
			deleted: notes.map((n) => n.path),
			returned: held.map((m) => fixedMountPath(m.mount))
		};
	});
}

/** Everything in a Skills folder of one's own is a rule of the person's, so no share goes there. */
function notAmongSkills(): NoteError {
	return new NoteError(
		'forbidden',
		'A folder other people shared cannot go in a Skills folder',
		'among_skills'
	);
}

export interface PlaceResult {
	/** The path of the shared folder now, as the caller reads it. */
	path: string;
	/** The person's own folder that holds it now, or null at the default place. */
	place: string | null;
	/** Notes of the person whose links by the place it left were rewritten. */
	updatedLinks: string[];
}

/**
 * Puts an accepted share in one of the person's own folders, or back at the default place with
 * `parent` null (decision 0164). `scope` is the person or one of their connections, in their own
 * notebook. The place belongs to the person, so a share they only read has one too. It holds the
 * exclusive lock on the person's folders: every new path there holds the shared one, so no path
 * and no place ever take each other's.
 *
 * Links in the fixed form open at every place. Links by the place it leaves get that form.
 *
 * An agent needs write access, and both the folder the share leaves and the one it enters must be
 * open to its changes: taking a share out of a protected folder would lift what protects it. A
 * connection limited to some folders takes no share out of them that it sees only there.
 */
export async function placeShare(
	before: Scope,
	shareId: string,
	rawParent: string | null
): Promise<PlaceResult> {
	const parent = rawParent === null ? null : requiredFolderPath(rawParent);
	const leaving = (placed: PlacedShare[]) => placed.filter((s) => s.shareId === shareId);
	const keys = async () => keysLinkingTo(before, leaving(await placedShares(before.userId)));
	return foldersTransactionIn(before, 'exclusive', { keys }, async (tx, scope, turn) => {
		// Against an answer, a removal or a deletion of the share at the same moment.
		await tx
			.select({ id: share.id })
			.from(share)
			.where(and(eq(share.id, shareId), eq(share.granteeId, scope.userId)))
			.for('update');
		const m = (await mountsForScope(scope, tx)).find(
			(m) => m.kind === 'share' && m.shareId === shareId
		);
		if (!m) throw new NoteError('not_found', 'No such shared folder');
		const flags = await folderFlags(scope.userId, tx);
		let parentFolderId: string | null = null;
		if (parent !== null) {
			if (!canSeePath(scope, flags, folderProbe(parent))) throw folderNotFound(parent);
			const [row] = await tx
				.select({ id: folder.id })
				.from(folder)
				.where(and(eq(folder.ownerId, scope.userId), eq(folder.path, parent)));
			if (!row) throw folderNotFound(parent);
			parentFolderId = row.id;
		}
		if (parent === null && !hasEverywhere(scope, m)) {
			throw new NoteError(
				'forbidden',
				'This connection sees the shared folder only inside the folder that holds it, so it cannot take it out'
			);
		}
		// From the share itself: `m` has no place when the connection does not see that folder.
		const everyPlaced = await placedShares(scope.userId, tx);
		const from = leaving(everyPlaced)[0]?.place ?? null;
		for (const at of [from, parent]) {
			assertWritable(scope, flags, at === null ? '_.md' : folderProbe(at));
		}
		const placed = { ...m, place: parent };
		const to = siteMountPath(placed);
		if (parent === from) {
			throw new NoteError('invalid_request', 'The shared folder is already in that place');
		}
		if (parent !== null) {
			// A share named "Skills" would be where the folder's own rules go.
			if (isInSkillsFolder(folderProbe(parent)) || isSkillsFolder(m.mount)) {
				throw notAmongSkills();
			}
			if (charLength(to) > MAX_PATH_LENGTH) {
				throw new NoteError('invalid_path', 'In that place a path gets too long', 'too_long');
			}
			const names = await namesIn(tx, scope.userId, parent, shareId);
			if (names.has(mountKey(m.mount))) {
				// What has the name can be hidden from an agent, so the answer is the same for all.
				throw scope.agent
					? new NoteError(
							'exists',
							(name) =>
								`"${name(parent)}" already holds something with the name "${m.mount}". This connection may not see it.`
						)
					: folderExists(to);
			}
		}
		const updatedLinks = await followLeaving(
			tx,
			scope,
			flags,
			turn,
			leaving(everyPlaced),
			everyPlaced
		);
		await tx.update(share).set({ parentFolderId }).where(eq(share.id, shareId));
		// The person reads the record on the site, also of what an assistant did.
		await recordFolderChange(tx, scope, 'moved', to, siteMountPath({ ...m, place: from }));
		return {
			path: mountPath(scope, placed, m.folderPath),
			place: parent,
			updatedLinks: updatedLinks.sort()
		};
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
	/** The path the caller sees, which is another one than it asked for when a share has a new place. */
	path: string;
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
	const canChange = isWritable(scope, flags, { path, isProtected: row.isProtected });
	return { ...row, path, canChange };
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

/**
 * Site only: marks a folder private or protected. Sub-folders inherit the flag. False when the
 * person has no such folder. A folder becomes private under the exclusive lock on the owner's
 * folders, as a new share and a folder move do, so no shared folder is private or under a private one.
 */
export async function setFolderFlagsById(
	userId: string,
	folderId: string,
	flags: { isPrivate?: boolean; isProtected?: boolean }
): Promise<boolean> {
	const own = and(eq(folder.ownerId, userId), eq(folder.id, folderId));
	const change = async (tx: Tx) => {
		const [row] = await tx
			.select({ path: folder.path, isPrivate: folder.isPrivate })
			.from(folder)
			.where(own)
			.for('no key update');
		await assertNotSuspended(userId, tx);
		if (!row) return false;
		if (flags.isPrivate && !row.isPrivate) await assertNotShared(tx, userId, row.path);
		await tx
			.update(folder)
			.set({ ...flags, updatedAt: new Date() })
			.where(own);
		return true;
	};
	return flags.isPrivate ? inOwnerFolders(userId, 'exclusive', change) : db.transaction(change);
}

/** Refuses when the folder or one below it is shared. Declined shares give nothing and do not count. */
async function assertNotShared(tx: Tx, userId: string, path: string): Promise<void> {
	const shares = await tx
		.select({ path: folder.path })
		.from(share)
		.innerJoin(folder, eq(folder.id, share.folderId))
		.where(and(eq(share.ownerId, userId), ne(share.status, 'declined')));
	if (shares.some((s) => isWithin(s.path, path))) {
		throw new NoteError(
			'forbidden',
			() => 'A shared folder cannot go inside a private folder',
			'private_share'
		);
	}
}

/** Site only: marks a note protected (agents read it, never change it). */
export async function setNoteProtected(
	userId: string,
	rawPath: string,
	isProtected: boolean
): Promise<void> {
	const path = normalizeNotePath(rawPath);
	await db.transaction(async (tx) => {
		const { row } = await lockForChange(tx, siteScope(userId), path);
		await tx.update(note).set({ isProtected }).where(eq(note.id, row.id));
	});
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
