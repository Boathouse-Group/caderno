import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { ORIGIN } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { instance, user } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { plansEnabled } from '#lib/server/plans/plans.ts';

export type InstanceState = typeof instance.$inferSelect;

/** Setup only ever goes from pending to done, so "done" is cached for the life of the process. */
let setupDone = false;

/** Tests only: forgets the cached state. */
export function resetSetupCacheForTests(): void {
	setupDone = false;
}

export async function instanceState(): Promise<InstanceState> {
	await db.insert(instance).values({ id: 1 }).onConflictDoNothing();
	const [row] = await db.select().from(instance).where(eq(instance.id, 1));
	return row;
}

/**
 * A self-hosted install runs the setup wizard until its first admin exists. Until then only
 * the wizard answers. The hosted service (plans configured) never runs it.
 */
export async function setupRequired(): Promise<boolean> {
	if (setupDone || plansEnabled()) return false;
	const state = await instanceState();
	setupDone = state.setupCompletedAt !== null;
	return !setupDone;
}

/** 16 hex digits in groups of four: easy to copy from a log, 64 bits to guess. */
function newSetupCode(): string {
	return (randomBytes(8).toString('hex').match(/.{4}/g) ?? []).join('-');
}

function normalizeCode(code: string): string {
	return code.toLowerCase().replace(/[^0-9a-f]/g, '');
}

function digest(code: string): Buffer {
	return createHash('sha256').update(normalizeCode(code)).digest();
}

/** The setup code, created on the first call while setup is pending. */
export async function setupCode(): Promise<string> {
	const state = await instanceState();
	if (state.setupCode) return state.setupCode;
	await db
		.update(instance)
		.set({ setupCode: newSetupCode(), updatedAt: new Date() })
		.where(and(eq(instance.id, 1), isNull(instance.setupCode)));
	return (await instanceState()).setupCode!;
}

/** Prints where and how to run the setup, on every start until it is done. */
export async function announceSetup(): Promise<void> {
	if (!(await setupRequired())) return;
	const code = await setupCode();
	const url = new URL('/setup', ORIGIN);
	logger.warn(
		{ setupUrl: `${url.href}?code=${code}` },
		`SETUP REQUIRED: open ${url.href} and enter the setup code ${code} (or open the setupUrl link). Until the first admin exists, only the setup page answers.`
	);
}

export async function setupCodeMatches(input: string | undefined | null): Promise<boolean> {
	if (!input || !(await setupRequired())) return false;
	const { setupCode: code } = await instanceState();
	if (!code) return false;
	return timingSafeEqual(digest(input), digest(code));
}

export async function markSettingsSaved(saved: boolean): Promise<void> {
	await instanceState();
	await db
		.update(instance)
		.set({ settingsSavedAt: saved ? new Date() : null, updatedAt: new Date() })
		.where(eq(instance.id, 1));
}

/** The address the setup wizard is about to sign in, the only account it may create. */
export async function setPendingAdmin(email: string): Promise<void> {
	await instanceState();
	await db
		.update(instance)
		.set({ adminEmail: email.trim().toLowerCase(), updatedAt: new Date() })
		.where(eq(instance.id, 1));
}

export async function isPendingAdmin(email: string): Promise<boolean> {
	const { adminEmail } = await instanceState();
	return adminEmail !== null && adminEmail === email.trim().toLowerCase();
}

/**
 * Makes the signed-in person the admin and ends the setup, when they are the account the
 * wizard signed in. Returns whether this call completed the setup.
 */
export async function completeSetup(person: { id: string; email: string }): Promise<boolean> {
	const done = await db
		.update(instance)
		.set({
			adminUserId: person.id,
			setupCompletedAt: new Date(),
			setupCode: null,
			updatedAt: new Date()
		})
		.where(
			and(
				eq(instance.id, 1),
				isNull(instance.setupCompletedAt),
				eq(instance.adminEmail, person.email.trim().toLowerCase())
			)
		)
		.returning({ id: instance.id });
	if (done.length === 0) return false;
	setupDone = true;
	logger.info({ userId: person.id }, 'setup complete: instance admin created');
	return true;
}

export async function isInstanceAdmin(userId: string): Promise<boolean> {
	const { adminUserId } = await instanceState();
	return adminUserId !== null && adminUserId === userId;
}

export async function accountExists(email: string): Promise<boolean> {
	const [row] = await db
		.select({ id: user.id })
		.from(user)
		.where(sql`lower(${user.email}) = ${email.trim().toLowerCase()}`)
		.limit(1);
	return row !== undefined;
}
