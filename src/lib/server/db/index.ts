import { drizzle } from 'drizzle-orm/postgres-js';
import type { MigrationConfig } from 'drizzle-orm/migrator';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { DATABASE_URL } from '$app/env/private';
import { logger } from '#lib/server/logger.ts';
import * as schema from './schema';

const client = postgres(DATABASE_URL, { onnotice: () => {} });

export const db = drizzle(client, { schema });

/**
 * A small pool of its own for advisory locks held across slow work, such as calls to Stripe.
 * The work inside queries through `db`, so a held lock never takes a connection that the work
 * needs, and many locks at once cannot exhaust the app's pool. Nothing connects until the
 * first lock.
 */
const lockClient = postgres(DATABASE_URL, { max: 4, onnotice: () => {} });

/**
 * Runs `fn` while this process holds the session advisory lock (`first`, `second`), on a
 * connection of the lock pool. No transaction stays open meanwhile. The lock is released when
 * `fn` ends, and by the server if the connection breaks. Never nest these calls: a lock taken
 * inside another one can wait for a connection that only the outer one would free.
 */
export async function withAdvisoryLock<T>(
	first: number,
	second: number,
	fn: () => Promise<T>
): Promise<T> {
	const conn = await lockClient.reserve();
	try {
		await conn`select pg_advisory_lock(${first}::int, ${second}::int)`;
		try {
			return await fn();
		} finally {
			await conn`select pg_advisory_unlock(${first}::int, ${second}::int)`;
		}
	} finally {
		conn.release();
	}
}

/**
 * Runs `fn` as `withAdvisoryLock` does when no other session holds the lock, and answers null
 * at once when one does.
 */
export async function withAdvisoryLockIfFree<T>(
	first: number,
	second: number,
	fn: () => Promise<T>
): Promise<T | null> {
	const conn = await lockClient.reserve();
	try {
		const [lock] = await conn<{ ok: boolean }[]>`
			select pg_try_advisory_lock(${first}::int, ${second}::int) as ok`;
		if (!lock?.ok) return null;
		try {
			return await fn();
		} finally {
			await conn`select pg_advisory_unlock(${first}::int, ${second}::int)`;
		}
	} finally {
		conn.release();
	}
}

/** Closes the pools, letting running queries finish for up to two seconds. */
export async function closeDatabase(): Promise<void> {
	await Promise.all([client.end({ timeout: 2 }), lockClient.end({ timeout: 2 })]);
}

/** The migrations' `lock_timeout` in milliseconds: how long one waits for a lock. */
export const MIGRATION_LOCK_TIMEOUT_MS = 5_000;

/**
 * The start of a notice a migration raises to report what it did: the migration connection
 * writes such a notice to the log, and drops every other one. A message holds counts only, never
 * a path, an owner or an id.
 */
export const MIGRATION_NOTICE_PREFIX = 'caderno-migration: ';

function logMigrationNotice(notice: { message?: string }): void {
	if (notice.message?.startsWith(MIGRATION_NOTICE_PREFIX)) logger.info(notice.message);
}

/** The session advisory lock that lets one process at a time run the migrations. */
export const MIGRATIONS_LOCK_ID = 7_100_404;

/** SQLSTATE `lock_not_available`, which a statement fails with when its lock times out. */
const LOCK_NOT_AVAILABLE = '55P03';

function hasCode(error: unknown, code: string): boolean {
	for (let cause = error; cause instanceof Error; cause = cause.cause) {
		if ((cause as { code?: unknown }).code === code) return true;
	}
	return false;
}

/**
 * Applies pending SQL migrations from `drizzle/`. Safe to run on every start.
 *
 * They run on a connection of their own with `lock_timeout`, so a migration that cannot get its
 * lock fails the start instead of queueing every later query on that table behind it. The
 * pending migrations share one transaction, so a failure applies none. The app's pool has no
 * lock timeout. A notice that starts with `MIGRATION_NOTICE_PREFIX` goes to the log; the others
 * are dropped.
 *
 * Processes that start together take turns under `MIGRATIONS_LOCK_ID`: the next one waits,
 * without the lock timeout, until the one before has ended, then reads what is still pending.
 * The lock ends with the connection.
 */
export async function runMigrations(
	config: MigrationConfig = { migrationsFolder: 'drizzle' }
): Promise<void> {
	const migrations = postgres(DATABASE_URL, {
		max: 1,
		onnotice: logMigrationNotice,
		connection: { lock_timeout: MIGRATION_LOCK_TIMEOUT_MS }
	});
	try {
		await migrations`select set_config('lock_timeout', '0', false)`;
		await migrations`select pg_advisory_lock(${MIGRATIONS_LOCK_ID}::bigint)`;
		await migrations`select set_config('lock_timeout', ${`${MIGRATION_LOCK_TIMEOUT_MS}ms`}, false)`;
		await migrate(drizzle(migrations), config);
	} catch (error) {
		if (!hasCode(error, LOCK_NOT_AVAILABLE)) throw error;
		throw new Error(
			`Database migrations gave up: one waited longer than its lock timeout for a lock another session holds. None was applied, and the server does not start; the next start tries again.`,
			{ cause: error }
		);
	} finally {
		await migrations.end();
	}
}
