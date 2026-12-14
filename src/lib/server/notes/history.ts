import { and, desc, eq, gte, isNotNull, isNull, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { PAGE_META_VERSION, pageTitle } from '#lib/markdown/page-meta.ts';
import { textHash } from '#lib/server/render/note-parse.ts';
import {
	connection,
	connectionChange,
	connectionUsage,
	note,
	noteVersion
} from '#lib/server/db/schema.ts';
import { folderChangesBy, RECENT_CHANGES, type FolderChange } from './folder-changes';
import { NoteError, normalizeNotePath, parentFolder, siteScope, type Scope } from './scope';
import { scopeNow } from './scope-now';
import { assertCanCreateNote, historySince } from '#lib/server/plans/plans.ts';
import { inOwnerFolders } from '#lib/server/sharing/lock.ts';
import { placedShares, takenByShare } from '#lib/server/sharing/sharing.ts';
import {
	ensureFolders,
	noteColumns,
	notFound,
	parseWritten,
	recordVersion,
	transactionAt,
	updateContent,
	type NoteRow,
	type Tx
} from './service';
import { inTurn, noteKey, type NoteTurn } from './turns';
import { pageMetaMissing } from './reparse';

type Q = Tx | typeof db;

/**
 * Who restores, when it is not the owner of the notes: an admin restoring in a team space.
 * With `tx` the restore joins the caller's transaction, which the caller opens in the note's
 * turn (`turns.ts`), given as `turn` when it has one to check.
 */
export interface RestoreOptions {
	actorId?: string;
	tx?: Tx;
	turn?: NoteTurn;
}

function actorScope(userId: string, actorId?: string): Scope {
	return actorId ? { ...siteScope(userId), actorId } : siteScope(userId);
}

/**
 * How the connections of other people appear in a history or a recycle bin: `neutral` (the
 * notebook owner's view: another person's connection is theirs to name, and stays unnamed)
 * or `named` (a team's admins, who audit the connections of members).
 */
export type OtherConnections = 'neutral' | 'named';

/** The connection's name when the reader may see it, as a SQL expression. */
function connectionLabel(userId: string, others: OtherConnections) {
	return others === 'named'
		? sql<string | null>`${connection.name}`
		: sql<string | null>`case when ${connection.userId} = ${userId} then ${connection.name} end`;
}

export interface VersionSummary {
	version: number;
	kind: 'create' | 'update' | 'move' | 'delete' | 'restore';
	path: string;
	/** Null when the change was made on the site, or through another person's connection. */
	connectionName: string | null;
	/** Made by someone other than the notebook's owner (a person the folder is shared with). */
	byOther: boolean;
	/** Who made the change; null when it is unknown. */
	actorUserId: string | null;
	createdAt: Date;
	size: number;
}

async function liveNote(userId: string, path: string, q: Q = db): Promise<NoteRow> {
	const [row] = await q
		.select(noteColumns)
		.from(note)
		.where(and(eq(note.ownerId, userId), eq(note.path, path), isNull(note.deletedAt)))
		.limit(1);
	if (!row) throw notFound(path);
	return row;
}

/** Every version of a live note, newest first. Site only. */
export async function listVersions(
	userId: string,
	rawPath: string,
	others: OtherConnections = 'neutral'
): Promise<VersionSummary[]> {
	const row = await liveNote(userId, normalizeNotePath(rawPath));
	const since = await historySince(userId);
	return db
		.select({
			version: noteVersion.version,
			kind: noteVersion.kind,
			path: noteVersion.path,
			connectionName: connectionLabel(userId, others),
			byOther: sql<boolean>`coalesce(${noteVersion.actorUserId} <> ${userId}, false)`,
			actorUserId: noteVersion.actorUserId,
			createdAt: noteVersion.createdAt,
			size: sql<number>`octet_length(${noteVersion.content})`.mapWith(Number)
		})
		.from(noteVersion)
		.leftJoin(connection, eq(connection.id, noteVersion.connectionId))
		.where(
			and(eq(noteVersion.noteId, row.id), since ? gte(noteVersion.createdAt, since) : undefined)
		)
		.orderBy(desc(noteVersion.version));
}

/** A version of a note, with the title the note has now. */
export interface ShownVersion {
	noteId: string;
	content: string;
	version: number;
	createdAt: Date;
	/** The title the note has now (`currentTitle`): the history page parses nothing. */
	title: string;
}

/** The title fields of a note's stored page metadata, without its targets. */
interface StoredTitle {
	title: string | null;
	version: number | null;
	text: string | null;
}

/**
 * The title the note page shows for a note now: the title its last parse stored (decision
 * 0146) when that parse read the note's current text, else the stored front matter `title`,
 * else its file name. The first `# heading` needs a full parse, so it counts only in the
 * stored title: a note whose parse is not stored is named by its file name (decision 0151).
 */
function currentTitle(row: NoteRow, stored: StoredTitle): string {
	if (stored.version === PAGE_META_VERSION && stored.text === textHash(row.content)) {
		return pageTitle(stored, row.path);
	}
	const { title } = row.frontmatter;
	return typeof title === 'string' ? title : pageTitle({ title: null }, row.path);
}

export async function getVersion(
	userId: string,
	rawPath: string,
	version: number,
	q: Q = db
): Promise<ShownVersion> {
	const row = await liveNote(userId, normalizeNotePath(rawPath), q);
	const [found] = await q
		.select({
			noteId: noteVersion.noteId,
			content: noteVersion.content,
			version: noteVersion.version,
			createdAt: noteVersion.createdAt,
			// Three small values of the stored page metadata, not its targets.
			metaTitle: sql<string | null>`${note.pageMeta}->>'title'`,
			metaVersion: sql<number | null>`(${note.pageMeta}->>'version')::int`,
			metaText: sql<string | null>`${note.pageMeta}->>'text'`
		})
		.from(noteVersion)
		.innerJoin(note, eq(note.id, noteVersion.noteId))
		.where(and(eq(noteVersion.noteId, row.id), eq(noteVersion.version, version)));
	const v = found && {
		noteId: found.noteId,
		content: found.content,
		version: found.version,
		createdAt: found.createdAt,
		title: currentTitle(row, {
			title: found.metaTitle,
			version: found.metaVersion,
			text: found.metaText
		})
	};
	const since = await historySince(userId, q);
	// Versions older than the plan's history window are kept but not offered.
	if (v && since && v.createdAt < since && v.version !== row.version) {
		throw new NoteError(
			'not_found',
			() => `Version ${version} is older than the history this plan keeps`
		);
	}
	if (!v) {
		throw new NoteError(
			'not_found',
			(name) => `Version ${version} of "${name(row.path)}" not found`
		);
	}
	return v;
}

/**
 * Makes an old version the current content again, as a new version, in the note's turn
 * (`turns.ts`). Nothing is lost. The note's metadata is pending until the parse after the
 * commit (`parseWritten`): on its own it parses then; inside a caller's transaction the caller
 * does, with the `restored` row.
 */
export async function restoreVersion(
	userId: string,
	rawPath: string,
	version: number,
	opts: RestoreOptions = {}
): Promise<{ version: number; restored: NoteRow }> {
	const path = normalizeNotePath(rawPath);
	const scope = actorScope(userId, opts.actorId);
	const restore = async (tx: Tx, turn?: NoteTurn) => {
		const [row] = await tx
			.select(noteColumns)
			.from(note)
			.where(and(eq(note.ownerId, userId), eq(note.path, path), isNull(note.deletedAt)))
			.for('update');
		await scopeNow(tx, scope);
		if (!row) throw notFound(path);
		turn?.hold(noteKey(row.id));
		const old = await getVersion(userId, path, version, tx);
		return updateContent(tx, scope, row, old.content, 'restore');
	};
	const restored = opts.tx
		? await restore(opts.tx, opts.turn)
		: await transactionAt(userId, path, restore);
	if (!opts.tx) await parseWritten(scope, restored);
	return { version: restored.version, restored };
}

/** The parse after the commit of a restore made inside a caller's transaction. */
export function parseRestored(restored: NoteRow, actorId?: string): Promise<void> {
	return parseWritten(actorScope(restored.ownerId, actorId), restored);
}

export interface TrashedNote {
	id: string;
	path: string;
	deletedAt: Date;
	/** Who deleted it: a connection name, or null for the site or another person's connection. */
	deletedBy: string | null;
	/** The person who deleted it, when known. */
	deletedById: string | null;
	/** Deleted by someone other than the notebook's owner. */
	byOther: boolean;
	size: number;
}

/** The recycle bin: deleted notes, most recent first. With `within`, only those of that folder. */
export async function listTrash(
	userId: string,
	opts: { within?: string; others?: OtherConnections } = {}
): Promise<TrashedNote[]> {
	const named = opts.others === 'named';
	const rows = await db
		.select({
			id: note.id,
			path: note.path,
			deletedAt: note.deletedAt,
			size: sql<number>`octet_length(${note.content})`.mapWith(Number),
			deletedBy: sql<string | null>`(
				select case when ${named} or c.user_id = ${userId} then c.name end
				from ${noteVersion} v left join ${connection} c on c.id = v.connection_id
				where v.note_id = "note"."id" and v.kind = 'delete' order by v.version desc limit 1)`,
			deletedById: sql<string | null>`(
				select v.actor_user_id from ${noteVersion} v
				where v.note_id = "note"."id" and v.kind = 'delete' order by v.version desc limit 1)`
		})
		.from(note)
		.where(
			and(
				eq(note.ownerId, userId),
				isNotNull(note.deletedAt),
				opts.within ? sql`starts_with(${note.path}, ${`${opts.within}/`})` : undefined
			)
		)
		.orderBy(desc(note.deletedAt));
	return rows.map((r) => ({
		...r,
		deletedAt: r.deletedAt!,
		byOther: r.deletedById !== null && r.deletedById !== userId
	}));
}

/**
 * Restores a deleted note, in its turn (`turns.ts`). When its path is taken, it comes back as
 * "<name> (restored).md"; when its folder is now the place of a share, it comes back in the
 * person's own folder that holds the share. With `within`, only a note of that folder. A caller
 * that gives its own `tx` holds the shared lock on the owner's folders there (`inOwnerFolders`)
 * and the turn.
 */
export async function restoreFromTrash(
	userId: string,
	noteId: string,
	opts: RestoreOptions & { within?: string } = {}
): Promise<{ path: string }> {
	const scope = actorScope(userId, opts.actorId);
	const restore = async (tx: Tx) => {
		const [row] = await tx
			.select(noteColumns)
			.from(note)
			.where(and(eq(note.ownerId, userId), eq(note.id, noteId), isNotNull(note.deletedAt)))
			.for('update');
		await scopeNow(tx, scope);
		if (!row || (opts.within && !row.path.startsWith(`${opts.within}/`))) {
			throw new NoteError('not_found', 'This note is not in the recycle bin');
		}
		await assertCanCreateNote(userId, tx);
		const placed = await placedShares(userId, tx);
		let back = row.path;
		// The note's folder is now the place of a share: it comes back in the folder that holds it.
		const share = takenByShare(placed, parentFolder(back));
		if (share) back = `${share.place}/${back.split('/').at(-1)}`;
		let path = back;
		for (let n = 1; ; n++) {
			const [taken] = await tx
				.select({ id: note.id })
				.from(note)
				.where(and(eq(note.ownerId, userId), eq(note.path, path), isNull(note.deletedAt)));
			if (!taken && !takenByShare(placed, path)) break;
			const suffix = n === 1 ? ' (restored)' : ` (restored ${n})`;
			path = back.replace(/\.md$/i, `${suffix}.md`);
		}
		await ensureFolders(tx, userId, path);
		// A note that has no plain text or no page metadata comes back pending, so the background
		// job parses it (decisions 0146 and 0148); one that has both keeps them.
		const missing = sql`(${note.plainText} is null or ${pageMetaMissing})`;
		const [restored] = await tx
			.update(note)
			.set({
				path,
				deletedAt: null,
				version: row.version + 1,
				updatedAt: new Date(),
				metaPending: sql`${note.metaPending} or ${missing}`,
				metaAttempts: sql`case when ${missing} then 0 else ${note.metaAttempts} end`,
				metaRetryAt: sql`case when ${missing} then null else ${note.metaRetryAt} end`
			})
			.where(eq(note.id, row.id))
			.returning(noteColumns);
		await recordVersion(tx, scope, restored, 'restore', row.path);
		return { path };
	};
	return opts.tx
		? restore(opts.tx)
		: inTurn([noteKey(noteId)], () => inOwnerFolders(userId, 'shared', restore));
}

/** Deletes a note from the recycle bin for good, with its history. */
export async function purgeFromTrash(userId: string, noteId: string): Promise<void> {
	await db.transaction(async (tx) => {
		const [row] = await tx
			.select({ id: note.id })
			.from(note)
			.where(and(eq(note.ownerId, userId), eq(note.id, noteId), isNotNull(note.deletedAt)))
			.for('update');
		await scopeNow(tx, siteScope(userId));
		if (!row) throw new NoteError('not_found', 'This note is not in the recycle bin');
		await tx.delete(note).where(eq(note.id, row.id));
	});
}

// ---------------------------------------------------------------- activity

/** Counts one tool call of a connection for today (UTC). */
export async function recordUsage(connectionId: string, kind: 'read' | 'write'): Promise<void> {
	const reads = kind === 'read' ? 1 : 0;
	const writes = kind === 'write' ? 1 : 0;
	await db
		.insert(connectionUsage)
		.values({ connectionId, day: sql`(now() at time zone 'utc')::date`, reads, writes })
		.onConflictDoUpdate({
			target: [connectionUsage.connectionId, connectionUsage.day],
			set: {
				reads: sql`${connectionUsage.reads} + ${reads}`,
				writes: sql`${connectionUsage.writes} + ${writes}`
			}
		});
}

export type RecentChange =
	| {
			on: 'note';
			/** The id of the version, the only value that two lines never share. */
			id: string;
			path: string;
			kind: VersionSummary['kind'];
			createdAt: Date;
			version: number;
	  }
	| ({ on: 'folder' } & FolderChange);

export interface ConnectionActivity {
	id: string;
	name: string;
	kind: 'oauth' | 'api_token';
	status: 'pending' | 'active' | 'revoked';
	reads: number;
	writes: number;
	/** Changes to notes and folders of the person's own notebook, newest first. */
	recent: RecentChange[];
	/** Changes the person made to its access, newest first; folders by id. */
	changes: {
		id: string;
		createdAt: Date;
		access: 'read' | 'write' | null;
		allFolders: boolean | null;
		foldersAdded: string[];
		foldersRemoved: string[];
	}[];
}

/**
 * How far back the activity view looks. The tick deletes daily counts, access changes and folder
 * changes older than this (retention.ts).
 */
export const ACTIVITY_DAYS = 30;

/** The start of the activity view's period. */
export const activitySince = (days = ACTIVITY_DAYS) =>
	new Date(Date.now() - days * 24 * 3600 * 1000);

/** Reads and writes per connection over the last `days` days, with the latest changes each made. */
export async function listActivity(
	userId: string,
	days = ACTIVITY_DAYS
): Promise<ConnectionActivity[]> {
	const since = activitySince(days);
	const conns = await db
		.select({
			id: connection.id,
			name: connection.name,
			kind: connection.kind,
			status: connection.status
		})
		.from(connection)
		.where(eq(connection.userId, userId))
		.orderBy(desc(connection.lastUsedAt));
	const result: ConnectionActivity[] = [];
	for (const c of conns) {
		const [usage] = await db
			.select({
				reads: sql<number>`coalesce(sum(${connectionUsage.reads}), 0)`.mapWith(Number),
				writes: sql<number>`coalesce(sum(${connectionUsage.writes}), 0)`.mapWith(Number)
			})
			.from(connectionUsage)
			.where(
				and(
					eq(connectionUsage.connectionId, c.id),
					gte(connectionUsage.day, since.toISOString().slice(0, 10))
				)
			);
		const notes = await db
			.select({
				id: noteVersion.id,
				path: noteVersion.path,
				kind: noteVersion.kind,
				createdAt: noteVersion.createdAt,
				version: noteVersion.version
			})
			.from(noteVersion)
			// Only changes to the person's own notes: paths in shared folders belong to their owner.
			.innerJoin(note, and(eq(note.id, noteVersion.noteId), eq(note.ownerId, userId)))
			.where(and(eq(noteVersion.connectionId, c.id), gte(noteVersion.createdAt, since)))
			.orderBy(desc(noteVersion.createdAt))
			.limit(RECENT_CHANGES);
		const folders = await folderChangesBy(userId, c.id, since);
		// A folder comes before the notes that moved or went with it, which have its moment.
		const recent: RecentChange[] = [
			...folders.map((f) => ({ on: 'folder' as const, ...f })),
			...notes.map((n) => ({ on: 'note' as const, ...n }))
		]
			.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
			.slice(0, RECENT_CHANGES);
		const changes = await db
			.select({
				id: connectionChange.id,
				createdAt: connectionChange.createdAt,
				access: connectionChange.access,
				allFolders: connectionChange.allFolders,
				foldersAdded: connectionChange.foldersAdded,
				foldersRemoved: connectionChange.foldersRemoved
			})
			.from(connectionChange)
			.where(and(eq(connectionChange.connectionId, c.id), gte(connectionChange.createdAt, since)))
			.orderBy(desc(connectionChange.createdAt))
			.limit(10);
		const quiet = usage.reads + usage.writes + recent.length + changes.length === 0;
		if (quiet && c.status !== 'active') continue;
		result.push({ ...c, reads: usage.reads, writes: usage.writes, recent, changes });
	}
	return result;
}

/** True when this scope is an agent connection whose calls are counted. */
export function countedConnection(scope: Scope): string | null {
	return scope.agent && scope.connectionId ? scope.connectionId : null;
}
