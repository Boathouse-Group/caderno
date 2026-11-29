import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { loadEnv } from 'vite';

/**
 * Empties a test database and applies the migrations, creating the database first when the
 * server has none of that name. Refuses any database whose name does not end in `suffix`, so
 * a wrong URL can never reach the development data.
 */
export async function resetDatabase(url: string | undefined, suffix: '_test' | '_e2e') {
	const name = url ? decodeURIComponent(new URL(url).pathname.slice(1)) : '';
	if (!url || !/^\w+$/.test(name) || !name.endsWith(suffix)) {
		throw new Error(`Refusing to reset a database whose name does not end in ${suffix}`);
	}
	const client = postgres(url, { max: 1, onnotice: () => {} });
	try {
		try {
			await client`select 1`;
		} catch (error) {
			if ((error as { code?: string }).code !== '3D000') throw error;
			const server = new URL(url);
			server.pathname = '/postgres';
			const admin = postgres(server.toString(), { max: 1, onnotice: () => {} });
			try {
				await admin.unsafe(`create database "${name}"`);
			} finally {
				await admin.end();
			}
		}
		await client.unsafe(
			'drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;'
		);
		await migrate(drizzle(client), { migrationsFolder: 'drizzle' });
	} finally {
		await client.end();
	}
}

/** Recreates the test database schema once per Vitest run. */
export default async function setup(): Promise<void> {
	await resetDatabase(loadEnv('test', process.cwd(), '').DATABASE_URL, '_test');
}
