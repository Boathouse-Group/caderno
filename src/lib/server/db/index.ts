import { drizzle } from 'drizzle-orm/postgres-js';
import type { MigrationConfig } from 'drizzle-orm/migrator';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { DATABASE_URL } from '$app/env/private';
import * as schema from './schema';

const client = postgres(DATABASE_URL, { onnotice: () => {} });

export const db = drizzle(client, { schema });

/** Closes the pool, letting running queries finish for up to two seconds. */
export async function closeDatabase(): Promise<void> {
	await client.end({ timeout: 2 });
}

/** The migrations' `lock_timeout` in milliseconds: how long one waits for a lock. */
export const MIGRATION_LOCK_TIMEOUT_MS = 5_000;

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
 * lock timeout.
 */
export async function runMigrations(
	config: MigrationConfig = { migrationsFolder: 'drizzle' }
): Promise<void> {
	const migrations = postgres(DATABASE_URL, {
		max: 1,
		onnotice: () => {},
		connection: { lock_timeout: MIGRATION_LOCK_TIMEOUT_MS }
	});
	try {
		await migrate(drizzle(migrations), config);
	} catch (error) {
		if (!hasCode(error, LOCK_NOT_AVAILABLE)) throw error;
		throw new Error(
			`Database migrations gave up: one waited more than ${MIGRATION_LOCK_TIMEOUT_MS / 1000}s for a lock another session holds. None was applied, and the server does not start; the next start tries again.`,
			{ cause: error }
		);
	} finally {
		await migrations.end();
	}
}
