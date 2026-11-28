import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { loadEnv } from 'vite';

/** Recreates the test database schema once per Vitest run. */
export default async function setup(): Promise<void> {
	const env = loadEnv('test', process.cwd(), '');
	const url = env.DATABASE_URL;
	if (!url || !/_test(\?|$)/.test(url)) {
		throw new Error('Refusing to reset a database whose name does not end in _test');
	}
	const client = postgres(url, { max: 1, onnotice: () => {} });
	try {
		await client.unsafe(
			'drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;'
		);
		await migrate(drizzle(client), { migrationsFolder: 'drizzle' });
	} finally {
		await client.end();
	}
}
