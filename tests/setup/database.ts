import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { loadEnv } from 'vite';
import { PAGE_META_VERSION } from '../../src/lib/markdown/page-meta.ts';

/** A host in the production namespace: `caderno-ns` as a name, or as a label of a longer one. */
const PRODUCTION_HOST = /(^|\.)caderno-ns(\.|$)/;

/** Throws when the URL names a server in the production namespace, whatever its database. */
export function refuseProductionHost(url: string): void {
	const host = new URL(url).hostname.toLowerCase();
	if (PRODUCTION_HOST.test(host)) {
		throw new Error(
			`Refusing a database on ${host}: it is in the production namespace (caderno-ns). Point DATABASE_URL at the development server.`
		);
	}
}

/**
 * Empties a test database and applies the migrations, creating the database first when the
 * server has none of that name. Refuses any database whose name does not end in `suffix` and
 * any server in the production namespace, so a wrong URL can never reach real data.
 */
export async function resetDatabase(url: string | undefined, suffix: '_test' | '_e2e') {
	if (url) refuseProductionHost(url);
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
	const url = loadEnv('test', process.cwd(), '').DATABASE_URL;
	await resetDatabase(url, '_test');
	// The test files share one database, so the tick's one-time fill of page metadata (decision
	// 0146) would parse the notes earlier files left without it, and add to the counts and the
	// pool jobs those tests check. It starts as done; `page-meta.spec.ts` runs it on its own
	// notes.
	const client = postgres(url, { max: 1, onnotice: () => {} });
	try {
		const kind = `note_page_meta_v${PAGE_META_VERSION}_filled`;
		await client`insert into operation_run (kind) values (${kind})`;
	} finally {
		await client.end();
	}
}
