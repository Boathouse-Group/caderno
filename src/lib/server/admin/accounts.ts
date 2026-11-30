import { and, asc, count, eq, gt, ne, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { connection, session, user, userSuspension } from '#lib/server/db/schema.ts';
import { revokeAllConnectionsIn } from '#lib/server/connections.ts';
import { cancelStripeAfterDeletion } from '#lib/server/billing/subscription.ts';
import { countNotes, getPlan, storedBytes } from '#lib/server/plans/plans.ts';
import { TEAM_OWNER_ID_PREFIX } from '#lib/server/teams/state.ts';
import {
	AccountDeletionError,
	deleteAccount,
	sharedFoldersOf,
	type RefusalCode
} from '../../../../scripts/account-deletion.ts';
import { isAdmin, lockAdmins } from './admins.ts';
import { recordAdminAction } from './log.ts';

/** How many accounts a search lists at most. */
export const SEARCH_LIMIT = 20;

/** Accounts whose email contains the text, team spaces' own accounts left out. */
export async function searchAccounts(text: string): Promise<{ id: string; email: string }[]> {
	const wanted = text.trim().toLowerCase();
	if (!wanted) return [];
	const pattern = `%${wanted.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
	return db
		.select({ id: user.id, email: user.email })
		.from(user)
		.where(
			and(
				sql`lower(${user.email}) like ${pattern}`,
				sql`${user.id} not like ${`${TEAM_OWNER_ID_PREFIX}%`}`
			)
		)
		.orderBy(sql`lower(${user.email}) = ${wanted} desc`, asc(user.email))
		.limit(SEARCH_LIMIT);
}

/**
 * What the account card shows: counts, the plan and the status, never anything a person
 * wrote (no note text, titles, paths or folder names).
 */
export interface AccountCard {
	id: string;
	email: string;
	createdAt: Date;
	admin: boolean;
	suspendedAt: Date | null;
	/** Null without plans (a self-hosted install). */
	plan: {
		id: string;
		endsAt: Date | null;
		byAdmin: boolean;
		fromTeam: boolean;
		unlimited: 'admin' | 'everyone' | null;
	} | null;
	notes: number;
	storageBytes: number;
	connections: number;
	sessions: number;
	/** Folders other people accepted, and how many people, which a deletion takes from them. Null when there are none. */
	sharedFolders: { folders: number; people: number } | null;
}

export async function accountCard(userId: string, now = new Date()): Promise<AccountCard | null> {
	if (userId.startsWith(TEAM_OWNER_ID_PREFIX)) return null;
	const [row] = await db
		.select({ id: user.id, email: user.email, createdAt: user.createdAt })
		.from(user)
		.where(eq(user.id, userId));
	if (!row) return null;
	const [plan, notes, bytes, connections, sessions, suspension, admin, shared] = await Promise.all([
		getPlan(userId, db, now),
		countNotes(userId),
		storedBytes(userId),
		db
			.select({ n: count() })
			.from(connection)
			.where(and(eq(connection.userId, userId), ne(connection.status, 'revoked')))
			.then(([r]) => r.n),
		db
			.select({ n: count() })
			.from(session)
			.where(and(eq(session.userId, userId), gt(session.expiresAt, now)))
			.then(([r]) => r.n),
		db
			.select({ at: userSuspension.suspendedAt })
			.from(userSuspension)
			.where(eq(userSuspension.userId, userId))
			.then(([r]) => r ?? null),
		isAdmin(userId),
		sharedFoldersOf(db.$client, userId)
	]);
	return {
		...row,
		admin,
		suspendedAt: suspension?.at ?? null,
		plan: plan
			? {
					id: plan.id,
					endsAt: plan.endsAt,
					byAdmin: plan.byAdmin,
					fromTeam: plan.fromTeam,
					unlimited: plan.unlimited
				}
			: null,
		notes,
		storageBytes: bytes,
		connections,
		sessions,
		sharedFolders: shared.folders > 0 ? shared : null
	};
}

export type AccountActionError =
	'not_found' | 'admin_account' | 'email_mismatch' | RefusalCode | 'ambiguous';

export class AccountActionRefused extends Error {
	constructor(
		readonly code: AccountActionError,
		/** Every case the deletion refused, for the page to list. */
		readonly codes: AccountActionError[] = [code]
	) {
		super(`account action refused: ${code}`);
	}
}

async function existing(userId: string): Promise<{ id: string; email: string }> {
	const [row] = await db
		.select({ id: user.id, email: user.email })
		.from(user)
		.where(eq(user.id, userId));
	if (!row || row.id.startsWith(TEAM_OWNER_ID_PREFIX)) throw new AccountActionRefused('not_found');
	return row;
}

/**
 * Suspends an account: it still signs in, but sees only the notice and the export, and every
 * write is refused. An admin is never suspended: remove them from the admins first.
 */
export async function suspendAccount(actorId: string, userId: string): Promise<void> {
	await existing(userId);
	await db.transaction(async (tx) => {
		// Under the admins lock, so an account being made an admin at the same time is either
		// refused here or refused as an admin there (admins.ts).
		await lockAdmins(tx);
		if (await isAdmin(userId, tx)) throw new AccountActionRefused('admin_account');
		const added = await tx
			.insert(userSuspension)
			.values({ userId, suspendedBy: actorId })
			.onConflictDoNothing()
			.returning({ id: userSuspension.userId });
		if (added.length === 0) return;
		await recordAdminAction(tx, { actorId, action: 'account_suspended', targetUserId: userId });
	});
}

/** Lifts a suspension: everything is as it was, since nothing was deleted. */
export async function reactivateAccount(actorId: string, userId: string): Promise<void> {
	await existing(userId);
	await db.transaction(async (tx) => {
		const removed = await tx
			.delete(userSuspension)
			.where(eq(userSuspension.userId, userId))
			.returning({ id: userSuspension.userId });
		if (removed.length === 0) return;
		await recordAdminAction(tx, { actorId, action: 'account_reactivated', targetUserId: userId });
	});
}

/**
 * Ends every session of the account. Sessions live only in the database (no cookie cache and
 * no secondary storage), so deleting their rows signs the person out on the next request.
 */
export async function endSessions(actorId: string, userId: string): Promise<number> {
	await existing(userId);
	return db.transaction(async (tx) => {
		const ended = await tx
			.delete(session)
			.where(eq(session.userId, userId))
			.returning({ id: session.id });
		await recordAdminAction(tx, {
			actorId,
			action: 'sessions_ended',
			targetUserId: userId,
			details: { sessions: ended.length }
		});
		return ended.length;
	});
}

/** Revokes every connection and API token of the account, as the person can one by one. */
export async function revokeConnections(actorId: string, userId: string): Promise<number> {
	await existing(userId);
	return db.transaction(async (tx) => {
		const revoked = await revokeAllConnectionsIn(tx, userId);
		await recordAdminAction(tx, {
			actorId,
			action: 'connections_revoked',
			targetUserId: userId,
			details: { connections: revoked }
		});
		return revoked;
	});
}

/**
 * Deletes the account and everything in it on the person's request, with the operator
 * script's logic and refusals (scripts/account-deletion.ts), the log row in its transaction.
 * `typedEmail` is the admin's confirmation: it must be the account's email.
 */
export async function deleteAccountByAdmin(
	actorId: string,
	userId: string,
	typedEmail: string
): Promise<void> {
	const account = await existing(userId);
	if (typedEmail.trim().toLowerCase() !== account.email.toLowerCase()) {
		throw new AccountActionRefused('email_mismatch');
	}
	let stripeSubscriptions: string[];
	try {
		({ stripeSubscriptions } = await deleteAccount(db.$client, account.email, {
			actor: { actorId },
			record: (tx, plan) =>
				tx`insert into admin_action (actor_id, action, target_user_id, details)
					values (${actorId}, 'account_deleted', ${userId}, ${JSON.stringify({
						notes: plan.deletes.notes + plan.deletes.notesInBin,
						connections: plan.deletes.connections
					})}::jsonb)`
		}));
	} catch (err) {
		if (!(err instanceof AccountDeletionError)) throw err;
		if (err.code === 'refused' && err.plan?.refusals.length) {
			const codes = err.plan.refusals.map((r) => r.code);
			throw new AccountActionRefused(codes[0], codes);
		}
		throw new AccountActionRefused(err.code === 'ambiguous' ? 'ambiguous' : 'not_found');
	}
	await cancelStripeAfterDeletion(stripeSubscriptions);
}
