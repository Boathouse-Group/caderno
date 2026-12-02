import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import { loadEnv } from 'vite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { db, MIGRATIONS_LOCK_ID } from './index';

const TABLE = 'lost_lock_probe';
const MIGRATIONS_TABLE = 'lost_lock_probe_migrations';

const killer = postgres(loadEnv('test', process.cwd(), '').DATABASE_URL, {
	max: 1,
	onnotice: () => {}
});

// The connection that holds the migrations lock breaks right before the migrator starts, as a
// restart of the database or a terminated backend would break it.
vi.mock('drizzle-orm/postgres-js/migrator', async (importOriginal) => {
	const original = await importOriginal<typeof import('drizzle-orm/postgres-js/migrator')>();
	return {
		...original,
		migrate: async (...args: Parameters<typeof original.migrate>) => {
			await killer`
				select pg_terminate_backend(pid) from pg_locks
				where locktype = 'advisory' and classid = 0 and objid = ${MIGRATIONS_LOCK_ID}::oid
					and granted`;
			await new Promise((resolve) => setTimeout(resolve, 300));
			return original.migrate(...args);
		}
	};
});

let folder: string;

beforeAll(async () => {
	folder = await mkdtemp(path.join(os.tmpdir(), 'migrations-'));
	await mkdir(path.join(folder, 'meta'));
	const entry = { idx: 0, version: '7', when: Date.now(), tag: '0000_probe', breakpoints: true };
	await writeFile(
		path.join(folder, 'meta', '_journal.json'),
		JSON.stringify({ version: '7', dialect: 'postgresql', entries: [entry] })
	);
	await writeFile(path.join(folder, '0000_probe.sql'), `CREATE TABLE "${TABLE}" (id int);`);
	await db.execute(sql.raw(`drop table if exists "${TABLE}"`));
	await db.execute(sql.raw(`drop table if exists drizzle."${MIGRATIONS_TABLE}"`));
});

afterAll(async () => {
	await db.execute(sql.raw(`drop table if exists "${TABLE}"`));
	await db.execute(sql.raw(`drop table if exists drizzle."${MIGRATIONS_TABLE}"`));
	await killer.end();
	await rm(folder, { recursive: true, force: true });
});

it('fails the start when the connection that holds the lock breaks, and migrates nothing', async () => {
	// The setup files have loaded the database module already, with the real migrator.
	vi.resetModules();
	const fresh = await import('./index');
	try {
		await expect(
			fresh.runMigrations({ migrationsFolder: folder, migrationsTable: MIGRATIONS_TABLE })
		).rejects.toThrow();
	} finally {
		await fresh.closeDatabase();
	}
	const rows = await db.execute(
		sql`select 1 from information_schema.tables where table_name = ${TABLE}`
	);
	expect(rows).toHaveLength(0);
}, 20_000);
