import { alias } from 'drizzle-orm/pg-core';
import { asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { adminAction, user } from '#lib/server/db/schema.ts';

/** Every kind of row in the admin log. */
export const ADMIN_ACTIONS = [
	'admin_added',
	'admin_removed',
	'plan_changed',
	'account_suspended',
	'account_reactivated',
	'sessions_ended',
	'connections_revoked',
	'account_deleted',
	'signups_changed',
	'instance_settings_saved'
] as const;

export type AdminActionKind = (typeof ADMIN_ACTIONS)[number];

/** Counts, ids, plan ids, dates and switches only: never content, titles or folder names. */
export type SafeDetails = Record<string, string | number | boolean | null>;

export interface AdminActionEntry {
	/** Null when the configuration did it (ADMIN_EMAIL), or when the actor's account is gone. */
	actorId: string | null;
	/** Set when the server's configuration acted: its own field, kept in `details.by`. */
	by?: 'configuration';
	action: AdminActionKind;
	targetUserId?: string | null;
	details?: SafeDetails;
}

/** Writes one row of the admin log, inside the transaction of the action it records. */
export async function recordAdminAction(
	q: Pick<typeof db, 'insert'>,
	entry: AdminActionEntry
): Promise<void> {
	await q.insert(adminAction).values({
		actorId: entry.actorId,
		action: entry.action,
		targetUserId: entry.targetUserId ?? null,
		details: { ...entry.details, ...(entry.by ? { by: entry.by } : {}) }
	});
}

export const ADMIN_LOG_PAGE_SIZE = 10;

export interface AdminLogRow {
	id: string;
	at: Date;
	action: string;
	/** Null for the configuration (`byConfiguration`), the owner, or an actor whose account is gone. */
	actorEmail: string | null;
	byConfiguration: boolean;
	/** The person deleted their own account in the settings (`details.by` is `owner`). */
	byOwner: boolean;
	/** The operator's deletion script (`details.by` is `script`). */
	byScript: boolean;
	/** The row was about an account since deleted, whose id the deletion removed. */
	targetDeleted: boolean;
	targetUserId: string | null;
	/** Null when the target account no longer exists. */
	targetEmail: string | null;
	details: SafeDetails;
}

/** Where a page of the log starts: right after (older than) or right before (newer than) a row. */
export type AdminLogCursor = { older: string } | { newer: string } | null;

export interface AdminLogPage {
	/** Newest first. */
	rows: AdminLogRow[];
	/** The id to page from to the older rows, or null on the last page. */
	older: string | null;
	/** The id to page from to the newer rows, or null on the first page. */
	newer: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One page of the admin log, newest first, by keyset on (time, id): the rows older than a
 * row, the rows newer than it, or the newest ones. The cursor is a row's id, compared by its
 * stored time, so the database's microseconds never round-trip through the page.
 */
export async function adminLog(cursor: AdminLogCursor = null): Promise<AdminLogPage> {
	const from =
		cursor && 'older' in cursor && UUID.test(cursor.older)
			? { dir: 'older' as const, id: cursor.older }
			: cursor && 'newer' in cursor && UUID.test(cursor.newer)
				? { dir: 'newer' as const, id: cursor.newer }
				: null;
	const anchor = from
		? sql`(select a.at from ${adminAction} a where a.id = ${from.id})`
		: undefined;
	const rows = await logRows(
		from?.dir === 'older'
			? sql`(${adminAction.at}, ${adminAction.id}) < (${anchor}, ${from.id}::uuid)`
			: from?.dir === 'newer'
				? sql`(${adminAction.at}, ${adminAction.id}) > (${anchor}, ${from.id}::uuid)`
				: undefined,
		from?.dir === 'newer' ? 'asc' : 'desc'
	);
	const full = rows.length > ADMIN_LOG_PAGE_SIZE;
	let page = rows.slice(0, ADMIN_LOG_PAGE_SIZE);
	if (from?.dir === 'newer') page = page.reverse();
	// A page reached from a row has rows on the side it came from; the other side is known
	// from the one extra row fetched.
	const hasOlder = from?.dir === 'newer' ? true : full;
	const hasNewer = from?.dir === 'older' ? true : from?.dir === 'newer' ? full : false;
	if (page.length === 0 && from) return adminLog(null);
	return {
		rows: page,
		older: hasOlder && page.length ? page[page.length - 1].id : null,
		newer: hasNewer && page.length ? page[0].id : null
	};
}

async function logRows(where: SQL | undefined, order: 'asc' | 'desc'): Promise<AdminLogRow[]> {
	const actor = alias(user, 'actor');
	const target = alias(user, 'target');
	const by = order === 'asc' ? asc : desc;
	const rows = await db
		.select({
			id: adminAction.id,
			at: adminAction.at,
			action: adminAction.action,
			actorId: adminAction.actorId,
			actorEmail: actor.email,
			targetUserId: adminAction.targetUserId,
			targetEmail: target.email,
			details: adminAction.details
		})
		.from(adminAction)
		.leftJoin(actor, eq(actor.id, adminAction.actorId))
		.leftJoin(target, eq(target.id, adminAction.targetUserId))
		.where(where)
		.orderBy(by(adminAction.at), by(adminAction.id))
		.limit(ADMIN_LOG_PAGE_SIZE + 1);
	return rows.map((r) => ({
		id: r.id,
		at: r.at,
		action: r.action,
		actorEmail: r.actorEmail,
		byConfiguration: r.details.by === 'configuration',
		byOwner: r.details.by === 'owner',
		byScript: r.details.by === 'script',
		targetDeleted: r.details.deletedAccount === true,
		targetUserId: r.targetUserId,
		targetEmail: r.targetEmail,
		details: r.details
	}));
}
