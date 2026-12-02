import { drizzle } from 'drizzle-orm/postgres-js';
import type { MigrationConfig } from 'drizzle-orm/migrator';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { DATABASE_URL } from '$app/env/private';
import { logger } from '#lib/server/logger.ts';
import { KEEPALIVE_PARAMETERS } from './keepalive';
import * as schema from './schema';

const client = postgres(DATABASE_URL, { onnotice: () => {} });

export const db = drizzle(client, { schema });

/**
 * A small pool of its own for advisory locks held across slow work, such as calls to Stripe.
 * The work inside queries through `db`, so a held lock never takes a connection that the work
 * needs, and many locks at once cannot exhaust the app's pool. Nothing connects until the
 * first lock. Four connections serve Stripe's waits (`withAdvisoryLock`); the background pass
 * (`withAdvisoryLockIfFree`) has a connection of its own, so it never waits for them.
 */
const lockClient = postgres(DATABASE_URL, {
	max: 4,
	onnotice: () => {},
	connection: KEEPALIVE_PARAMETERS
});

/** The one connection of `withAdvisoryLockIfFree`, created by its first call. */
let tryLockClient: postgres.Sql | undefined;
let tryLockBusy = false;

function tryLockConnection(): postgres.Sql {
	return (tryLockClient ??= postgres(DATABASE_URL, {
		max: 1,
		onnotice: () => {},
		connection: KEEPALIVE_PARAMETERS
	}));
}

/** Releases a session advisory lock without letting a failure hide what the caller got. */
async function unlock(conn: postgres.ReservedSql, first: number, second: number): Promise<void> {
	try {
		await conn`select pg_advisory_unlock(${first}::int, ${second}::int)`;
	} catch (err) {
		logger.warn(
			{ err },
			'an advisory lock was not released by its holder; the server releases it when the connection ends'
		);
	}
}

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
			await unlock(conn, first, second);
		}
	} finally {
		conn.release();
	}
}

/**
 * Runs `fn` while this process holds the session advisory lock (`first`, `second`), as
 * `withAdvisoryLock` does, and answers null at once, without running it, when another session
 * holds the lock or another call of this function is running in this process. It uses a
 * connection of its own that no wait for a lock of `withAdvisoryLock` can take, and keeps it
 * while `fn` runs.
 */
export async function withAdvisoryLockIfFree<T>(
	first: number,
	second: number,
	fn: () => Promise<T>
): Promise<T | null> {
	if (tryLockBusy) return null;
	tryLockBusy = true;
	try {
		const conn = await tryLockConnection().reserve();
		try {
			const [row] = await conn<{ ok: boolean }[]>`
				select pg_try_advisory_lock(${first}::int, ${second}::int) as ok`;
			if (!row.ok) return null;
			try {
				return await fn();
			} finally {
				await unlock(conn, first, second);
			}
		} finally {
			conn.release();
		}
	} finally {
		tryLockBusy = false;
	}
}

/** Closes the pools, letting running queries finish for up to two seconds. */
export async function closeDatabase(): Promise<void> {
	await Promise.all([
		client.end({ timeout: 2 }),
		lockClient.end({ timeout: 2 }),
		tryLockClient?.end({ timeout: 2 })
	]);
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

/** How long a process waits for another process's migrations before its start fails. */
export const MIGRATION_LOCK_WAIT_MS = 120_000;

class MigrationWaitTimeout extends Error {
	constructor(waitedMs: number, cause: unknown) {
		super(
			`Database migrations did not start: another process held the migrations lock for more than ${waitedMs / 1000} s. None was applied, and the server does not start; the next start tries again.`,
			{ cause }
		);
		this.name = 'MigrationWaitTimeout';
	}
}

/** SQLSTATE `lock_not_available`, which a statement fails with when its lock times out. */
export const LOCK_NOT_AVAILABLE = '55P03';

/** Whether the error, or an error it wraps, carries this SQLSTATE. */
export function hasCode(error: unknown, code: string): boolean {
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
 * Processes that start together take turns under `MIGRATIONS_LOCK_ID`: the next one logs that
 * it waits, waits up to `lockWaitMs` (not under the migrations' lock timeout) until the one
 * before has ended, then reads what is still pending. After that wait it fails the start, so
 * the platform restarts it and the wait shows. The lock ends with the connection, which is
 * never retired between taking the lock and the end of the migrations. If the connection
 * breaks, the client ends and the start fails: nothing migrates without the lock.
 */
export async function runMigrations(
	config: MigrationConfig = { migrationsFolder: 'drizzle' },
	lockWaitMs: number = MIGRATION_LOCK_WAIT_MS
): Promise<void> {
	let finished = false;
	const migrations = postgres(DATABASE_URL, {
		max: 1,
		max_lifetime: null,
		onnotice: logMigrationNotice,
		connection: { ...KEEPALIVE_PARAMETERS, lock_timeout: MIGRATION_LOCK_TIMEOUT_MS },
		// postgres.js opens a new connection when one breaks, and the lock ended with the old one.
		// Ending the client at the first close leaves no connection to run the rest on, so a
		// broken connection fails the start.
		onclose: () => {
			if (!finished) void migrations.end().catch(() => {});
		}
	});
	try {
		const [first] = await migrations<{ ok: boolean }[]>`
			select pg_try_advisory_lock(${MIGRATIONS_LOCK_ID}::bigint) as ok`;
		if (!first.ok) {
			logger.info('waiting for another process to finish its migrations');
			await migrations`select set_config('lock_timeout', ${`${lockWaitMs}ms`}, false)`;
			try {
				await migrations`select pg_advisory_lock(${MIGRATIONS_LOCK_ID}::bigint)`;
			} catch (error) {
				if (!hasCode(error, LOCK_NOT_AVAILABLE)) throw error;
				throw new MigrationWaitTimeout(lockWaitMs, error);
			}
			await migrations`select set_config('lock_timeout', ${`${MIGRATION_LOCK_TIMEOUT_MS}ms`}, false)`;
		}
		await migrate(drizzle(migrations), config);
	} catch (error) {
		if (error instanceof MigrationWaitTimeout || !hasCode(error, LOCK_NOT_AVAILABLE)) throw error;
		throw new Error(
			`Database migrations gave up: one waited longer than its lock timeout for a lock another session holds. None was applied, and the server does not start; the next start tries again.`,
			{ cause: error }
		);
	} finally {
		finished = true;
		await migrations.end();
	}
}
