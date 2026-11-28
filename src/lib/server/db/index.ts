import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { DATABASE_URL } from '$app/env/private';
import * as schema from './schema';

const client = postgres(DATABASE_URL, { onnotice: () => {} });

export const db = drizzle(client, { schema });

/** Closes the pool, letting running queries finish for up to five seconds. */
export async function closeDatabase(): Promise<void> {
	await client.end({ timeout: 5 });
}

/** Applies pending SQL migrations from `drizzle/`. Safe to run on every start. */
export async function runMigrations(migrationsFolder = 'drizzle'): Promise<void> {
	await migrate(db, { migrationsFolder });
}
