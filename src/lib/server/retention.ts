import { lt, sql, type SQLWrapper } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	connectionChange,
	connectionUsage,
	deletedAccount,
	emailFailure,
	folderChange,
	rateLimit,
	renderTimeout,
	session,
	stripeEvent,
	verification
} from '#lib/server/db/schema.ts';
import { expiredEmailFailures } from '#lib/server/emails/failures.ts';
import { ACTIVITY_DAYS } from '#lib/server/notes/history.ts';

/** How many rows one pass deleted, per table. */
export interface Pruned {
	sessions: number;
	verifications: number;
	rateLimits: number;
	renderTimeouts: number;
	emailFailures: number;
	connectionUsage: number;
	connectionChanges: number;
	folderChanges: number;
	deletedAccounts: number;
	stripeEvents: number;
}

/**
 * How long the hash of a deleted account's id stays: as long as a backup can hold the account
 * (the hosted service's backups are replaced within 30 days).
 */
export const DELETED_ACCOUNT_DAYS = 30;

/**
 * How long the id of a handled Stripe event stays (decision 0129): well past the days in which
 * Stripe retries a delivery and the 30 days for which it keeps an event that can be resent.
 */
export const STRIPE_EVENT_DAYS = 90;

/** Runs a delete and returns how many rows it removed, without sending the rows back. */
async function countDeleted(remove: SQLWrapper): Promise<number> {
	const rows = await db.execute<{ n: number }>(
		sql`with removed as (${remove.getSQL()} returning 1) select count(*)::int as n from removed`
	);
	return [...rows][0]?.n ?? 0;
}

/**
 * Deletes the rows with personal data whose time is over, as the privacy policy promises:
 * sessions past their end (their IP address and browser), verification rows past their end
 * (a sign-in link holds an email) and request counters whose window has ended (keyed by IP
 * address, email or account). Better Auth deletes a session or a verification only when it
 * reads it, so a row nobody reads again would stay. A counter whose window ended starts from
 * zero on its next request, so deleting it changes no limit. Email send failures go after
 * their retention window too, and a connection's daily counts and access changes and the changes
 * to folders once they are older than the activity view shows (`ACTIVITY_DAYS`), the hash of a deleted account's id
 * once no backup can bring the account back (`DELETED_ACCOUNT_DAYS`), and the ids of handled
 * Stripe events once Stripe can no longer send them again (`STRIPE_EVENT_DAYS`). The memory of
 * texts that ran out of time (`render_timeout`, decision 0145) goes once its few minutes end.
 *
 * Sessions, verifications and email failures compare with `now`, the app's clock that wrote
 * them. Counters and the time-out memory compare with the database's clock, which wrote and
 * reads them (`#lib/server/rate-limit/limiter.ts`, `#lib/server/render/timeouts.ts`).
 */
export async function pruneExpired(now = new Date()): Promise<Pruned> {
	const sessions = await countDeleted(db.delete(session).where(lt(session.expiresAt, now)));
	const verifications = await countDeleted(
		db.delete(verification).where(lt(verification.expiresAt, now))
	);
	const rateLimits = await countDeleted(
		db.delete(rateLimit).where(sql`${rateLimit.resetAt} <= now()`)
	);
	const renderTimeouts = await countDeleted(
		db.delete(renderTimeout).where(sql`${renderTimeout.expiresAt} <= now()`)
	);
	const emailFailures = await countDeleted(
		db.delete(emailFailure).where(expiredEmailFailures(now))
	);
	// The same cut-off as the activity view: a day it still sums stays.
	const since = new Date(now.getTime() - ACTIVITY_DAYS * 24 * 3600 * 1000);
	const connectionUsageDeleted = await countDeleted(
		db.delete(connectionUsage).where(lt(connectionUsage.day, since.toISOString().slice(0, 10)))
	);
	const connectionChanges = await countDeleted(
		db.delete(connectionChange).where(lt(connectionChange.createdAt, since))
	);
	const folderChanges = await countDeleted(
		db.delete(folderChange).where(lt(folderChange.createdAt, since))
	);
	const deletedAccounts = await countDeleted(
		db
			.delete(deletedAccount)
			.where(
				lt(
					deletedAccount.deletedAt,
					new Date(now.getTime() - DELETED_ACCOUNT_DAYS * 24 * 3600 * 1000)
				)
			)
	);
	const stripeEvents = await countDeleted(
		db
			.delete(stripeEvent)
			.where(
				lt(stripeEvent.processedAt, new Date(now.getTime() - STRIPE_EVENT_DAYS * 24 * 3600 * 1000))
			)
	);
	return {
		deletedAccounts,
		stripeEvents,
		sessions,
		verifications,
		rateLimits,
		renderTimeouts,
		emailFailures,
		connectionUsage: connectionUsageDeleted,
		connectionChanges,
		folderChanges
	};
}
