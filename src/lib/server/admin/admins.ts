import { asc, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { ADMIN_EMAIL } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { admin, instance, user } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { isTeamOwnerId } from '#lib/server/teams/state.ts';
import { sendAdminChangeEmails, type AdminChange } from './emails.ts';
import { recordAdminAction } from './log.ts';
import { isSuspended } from './suspension.ts';

type Q = Pick<typeof db, 'select'>;
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The email of the admin the configuration names (ADMIN_EMAIL), lower case; null when unset. */
let configuredAdminEmail = ADMIN_EMAIL?.trim().toLowerCase() || null;

/** Tests only: replaces ADMIN_EMAIL (undefined: back to the configuration). */
export function setConfiguredAdminEmailForTests(email: string | null | undefined): void {
	configuredAdminEmail =
		email === undefined
			? ADMIN_EMAIL?.trim().toLowerCase() || null
			: (email?.toLowerCase() ?? null);
}

/** Every change to the set of admins takes this lock, so two changes never see the same count. */
const ADMINS_LOCK_ID = 7_100_402;

export type AdminSource = 'configuration' | 'setup' | 'admin';

export async function isAdmin(userId: string, q: Q = db): Promise<boolean> {
	const [row] = await q
		.select({ id: admin.userId })
		.from(admin)
		.where(eq(admin.userId, userId))
		.limit(1);
	return row !== undefined;
}

export interface AdminView {
	userId: string;
	email: string;
	source: AdminSource;
	addedAt: Date;
	addedByEmail: string | null;
	/** The configuration names this account: the tab cannot remove it. */
	configured: boolean;
}

export async function listAdmins(q: Q = db): Promise<AdminView[]> {
	const by = alias(user, 'added_by_user');
	const rows = await q
		.select({
			userId: admin.userId,
			email: user.email,
			source: admin.source,
			addedAt: admin.addedAt,
			addedByEmail: by.email
		})
		.from(admin)
		.innerJoin(user, eq(user.id, admin.userId))
		.leftJoin(by, eq(by.id, admin.addedBy))
		.orderBy(asc(admin.addedAt), asc(user.email));
	return rows.map((r) => ({
		...r,
		source: r.source as AdminSource,
		configured: isConfiguredAdmin(r.email)
	}));
}

/** Printable ASCII only: Unicode lower-casing maps other letters onto ASCII ones (the Kelvin sign onto k). */
const ASCII_ADDRESS = /^[!-~]+$/;

/**
 * Whether the account's email is the one ADMIN_EMAIL names: the stored address must itself be
 * ASCII, and equal to the configured one in lower case. No Unicode look-alike matches.
 */
export function isConfiguredAdmin(email: string): boolean {
	const address = email.trim();
	return (
		configuredAdminEmail !== null &&
		ASCII_ADDRESS.test(address) &&
		address.toLowerCase() === configuredAdminEmail
	);
}

/**
 * Whether the admin may change the installation's email server and sign-in provider: the
 * account ADMIN_EMAIL names, or the account the setup wizard made the first admin. Those
 * settings decide who can sign in as anyone, so other admins do not get them (decision 0098).
 */
export async function mayChangeInstanceSettings(userId: string, q: Q = db): Promise<boolean> {
	const [account] = await q
		.select({ email: user.email })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	if (!account) return false;
	if (isConfiguredAdmin(account.email)) return true;
	const [setup] = await q
		.select({ id: instance.adminUserId })
		.from(instance)
		.where(eq(instance.id, 1))
		.limit(1);
	return setup?.id === userId;
}

export type AdminErrorCode =
	'no_account' | 'already_admin' | 'not_admin' | 'last_admin' | 'configured' | 'suspended';

export class AdminError extends Error {
	constructor(readonly code: AdminErrorCode) {
		super(`admin change refused: ${code}`);
	}
}

/** Takes the admins lock for the rest of the transaction. */
export async function lockAdmins(tx: Tx): Promise<void> {
	await tx.execute(sql`select pg_advisory_xact_lock(${ADMINS_LOCK_ID})`);
}

async function accountByEmail(q: Q, email: string, asciiOnly = false) {
	const [row] = await q
		.select({ id: user.id, email: user.email })
		.from(user)
		.where(
			asciiOnly
				? sql`lower(${user.email}) = ${email.trim().toLowerCase()} and ${user.email} ~ '^[!-~]+$'`
				: sql`lower(${user.email}) = ${email.trim().toLowerCase()}`
		)
		.limit(1);
	// The account of a team space is nobody's.
	return row && !isTeamOwnerId(row.id) ? row : null;
}

async function emailOf(q: Q, userId: string | null): Promise<string | null> {
	if (!userId) return null;
	const [row] = await q.select({ email: user.email }).from(user).where(eq(user.id, userId));
	return row?.email ?? null;
}

async function notify(change: AdminChange, extra: { id: string; email: string }[] = []) {
	const admins = await listAdmins();
	const recipients = [...admins.map((a) => ({ id: a.userId, email: a.email })), ...extra];
	await sendAdminChangeEmails(change, recipients);
}

/**
 * Makes an existing account an admin, writing the log row in the same transaction, then
 * tells every admin. Returns the new admin's id.
 */
export async function addAdmin(actorId: string, email: string): Promise<string> {
	const added = await db.transaction(async (tx) => {
		await lockAdmins(tx);
		const account = await accountByEmail(tx, email);
		if (!account) throw new AdminError('no_account');
		// A suspended account is not made an admin: the suspension check runs under the lock
		// that also guards the suspension of an admin (accounts.ts).
		if (await isSuspended(account.id, tx)) throw new AdminError('suspended');
		const inserted = await tx
			.insert(admin)
			.values({ userId: account.id, source: 'admin', addedBy: actorId })
			.onConflictDoNothing()
			.returning({ id: admin.userId });
		if (inserted.length === 0) throw new AdminError('already_admin');
		await recordAdminAction(tx, {
			actorId,
			action: 'admin_added',
			targetUserId: account.id,
			details: { source: 'admin' }
		});
		return { ...account, actorEmail: await emailOf(tx, actorId) };
	});
	await notify({ change: 'added', email: added.email, actorEmail: added.actorEmail });
	return added.id;
}

/**
 * Removes an admin. Refused for the last admin and for the admin the configuration names.
 * The count is taken under the admins lock, so two removals at once cannot both pass.
 */
export async function removeAdmin(actorId: string, userId: string): Promise<void> {
	const removed = await db.transaction(async (tx) => {
		await lockAdmins(tx);
		const admins = await listAdmins(tx);
		const target = admins.find((a) => a.userId === userId);
		if (!target) throw new AdminError('not_admin');
		if (target.configured) throw new AdminError('configured');
		if (admins.length <= 1) throw new AdminError('last_admin');
		await tx.delete(admin).where(eq(admin.userId, userId));
		await recordAdminAction(tx, {
			actorId,
			action: 'admin_removed',
			targetUserId: userId,
			details: { source: target.source }
		});
		return { id: userId, email: target.email, actorEmail: await emailOf(tx, actorId) };
	});
	await notify({ change: 'removed', email: removed.email, actorEmail: removed.actorEmail }, [
		{ id: removed.id, email: removed.email }
	]);
}

/** The setup wizard's first admin. No email: nobody else is an admin yet. */
export async function addSetupAdmin(userId: string): Promise<void> {
	await db.transaction(async (tx) => {
		await lockAdmins(tx);
		const inserted = await tx
			.insert(admin)
			.values({ userId, source: 'setup' })
			.onConflictDoNothing()
			.returning({ id: admin.userId });
		if (inserted.length === 0) return;
		await recordAdminAction(tx, {
			actorId: userId,
			action: 'admin_added',
			targetUserId: userId,
			details: { source: 'setup' }
		});
	});
}

/**
 * Makes the account that ADMIN_EMAIL names an admin, if it exists and is not one yet: at
 * start, and when that account signs in (`userId`, for an account created after the start).
 */
export async function ensureConfiguredAdmin(userId?: string): Promise<boolean> {
	if (!configuredAdminEmail) return false;
	const account = userId
		? await db
				.select({ id: user.id, email: user.email })
				.from(user)
				.where(eq(user.id, userId))
				.then(([row]) => (row && isConfiguredAdmin(row.email) ? row : null))
		: await accountByEmail(db, configuredAdminEmail, true);
	if (!account || isTeamOwnerId(account.id)) return false;
	if (await isAdmin(account.id)) return false;
	const outcome = await db.transaction(async (tx) => {
		await lockAdmins(tx);
		// Under the same lock as `addAdmin`: a suspended account is not made an admin.
		if (await isSuspended(account.id, tx)) return 'suspended';
		const inserted = await tx
			.insert(admin)
			.values({ userId: account.id, source: 'configuration' })
			.onConflictDoNothing()
			.returning({ id: admin.userId });
		if (inserted.length === 0) return 'present';
		await recordAdminAction(tx, {
			actorId: null,
			by: 'configuration',
			action: 'admin_added',
			targetUserId: account.id,
			details: { source: 'configuration' }
		});
		return 'added';
	});
	if (outcome === 'suspended') {
		logger.warn(
			{ userId: account.id },
			'the account ADMIN_EMAIL names is suspended: not made an admin'
		);
	}
	const added = outcome === 'added';
	if (added) {
		logger.info({ userId: account.id }, 'admin from the configuration added');
		await notify({ change: 'added', email: account.email, actorEmail: null });
	}
	return added;
}
