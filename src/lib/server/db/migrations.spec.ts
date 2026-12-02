import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import { loadEnv } from 'vite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { logger } from '#lib/server/logger.ts';
import { db, MIGRATION_LOCK_TIMEOUT_MS, MIGRATIONS_LOCK_ID, runMigrations } from './index';

const TABLE = 'lock_timeout_probe';
const MIGRATIONS_TABLE = 'lock_timeout_probe_migrations';
const TOGETHER_TABLE = 'migrations_together_probe';
const TOGETHER_MIGRATIONS_TABLE = 'migrations_together_probe_migrations';
const KEEPALIVE_MIGRATIONS_TABLE = 'migrations_keepalive_probe_migrations';

const holder = postgres(loadEnv('test', process.cwd(), '').DATABASE_URL, {
	max: 1,
	onnotice: () => {}
});

/** A folder of one migration, `0000_probe`, made of `statements`. */
async function migrationFolder(statements: string[]): Promise<string> {
	const folder = await mkdtemp(path.join(os.tmpdir(), 'migrations-'));
	await mkdir(path.join(folder, 'meta'));
	const entry = { idx: 0, version: '7', when: Date.now(), tag: '0000_probe', breakpoints: true };
	await writeFile(
		path.join(folder, 'meta', '_journal.json'),
		JSON.stringify({ version: '7', dialect: 'postgresql', entries: [entry] })
	);
	await writeFile(
		path.join(folder, '0000_probe.sql'),
		statements.join('\n--> statement-breakpoint\n')
	);
	return folder;
}

let folder: string;
let togetherFolder: string;
const config = () => ({ migrationsFolder: folder, migrationsTable: MIGRATIONS_TABLE });

beforeAll(async () => {
	folder = await migrationFolder([
		`ALTER TABLE "${TABLE}" ADD COLUMN "added" boolean DEFAULT false NOT NULL;`
	]);
	// Longer than the lock timeout, with the table locked: a second run that does not wait for
	// the first one would give up on that lock or add the column a second time.
	togetherFolder = await migrationFolder([
		`ALTER TABLE "${TOGETHER_TABLE}" ADD COLUMN "added" boolean DEFAULT false NOT NULL;`,
		`SELECT pg_sleep(${(MIGRATION_LOCK_TIMEOUT_MS + 1_000) / 1_000});`,
		`INSERT INTO "${TOGETHER_TABLE}" (id) VALUES (1);`
	]);
	for (const table of [TABLE, TOGETHER_TABLE]) {
		await db.execute(sql.raw(`drop table if exists "${table}"; create table "${table}" (id int)`));
	}
	for (const table of [MIGRATIONS_TABLE, TOGETHER_MIGRATIONS_TABLE]) {
		await db.execute(sql.raw(`drop table if exists drizzle."${table}"`));
	}
});

afterAll(async () => {
	for (const table of [TABLE, TOGETHER_TABLE]) {
		await db.execute(sql.raw(`drop table if exists "${table}"`));
	}
	for (const table of [MIGRATIONS_TABLE, TOGETHER_MIGRATIONS_TABLE]) {
		await db.execute(sql.raw(`drop table if exists drizzle."${table}"`));
	}
	await holder.end();
	await rm(folder, { recursive: true, force: true });
	await rm(togetherFolder, { recursive: true, force: true });
});

/** Holds a lock on the probe table, as a long transaction of a running server would. */
async function holdLock(): Promise<() => Promise<void>> {
	let release!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	let locked!: () => void;
	const lockTaken = new Promise<void>((resolve) => (locked = resolve));
	const transaction = holder.begin(async (tx) => {
		await tx.unsafe(`lock table "${TABLE}" in access share mode`);
		locked();
		await released;
	});
	await lockTaken;
	return async () => {
		release();
		await transaction;
	};
}

async function columnAdded(): Promise<boolean> {
	const rows = await db.execute(
		sql`select 1 from information_schema.columns where table_name = ${TABLE} and column_name = 'added'`
	);
	return rows.length > 0;
}

describe('runMigrations', () => {
	it('gives up on a lock held longer than the lock timeout, applies nothing, and succeeds once the lock is free', async () => {
		expect(MIGRATION_LOCK_TIMEOUT_MS).toBe(5_000);
		const release = await holdLock();
		const started = Date.now();
		let failure: unknown;
		try {
			await runMigrations(config());
		} catch (error) {
			failure = error;
		} finally {
			await release();
		}
		const waited = Date.now() - started;

		expect(failure).toBeInstanceOf(Error);
		expect((failure as Error).message).toMatch(
			/^Database migrations gave up: one waited longer than its lock timeout for a lock/
		);
		expect(waited).toBeGreaterThanOrEqual(4_900);
		expect(waited).toBeLessThan(9_000);
		expect(await columnAdded()).toBe(false);
		const applied = await db.execute(sql.raw(`select 1 from drizzle."${MIGRATIONS_TABLE}"`));
		expect(applied).toHaveLength(0);

		await runMigrations(config());
		expect(await columnAdded()).toBe(true);
	}, 20_000);

	it('applies each migration once when two processes start together, the second waiting past the lock timeout', async () => {
		const together = {
			migrationsFolder: togetherFolder,
			migrationsTable: TOGETHER_MIGRATIONS_TABLE
		};
		const results = await Promise.allSettled([runMigrations(together), runMigrations(together)]);

		expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
		const rows = await db.execute(sql.raw(`select id from "${TOGETHER_TABLE}"`));
		expect(rows).toHaveLength(1);
		const applied = await db.execute(
			sql.raw(`select 1 from drizzle."${TOGETHER_MIGRATIONS_TABLE}"`)
		);
		expect(applied).toHaveLength(1);
	}, 30_000);

	it('logs the wait and fails the start after the bound when another process keeps the migrations lock', async () => {
		const info = vi.spyOn(logger, 'info').mockImplementation(() => undefined);
		await holder`select pg_advisory_lock(${MIGRATIONS_LOCK_ID}::bigint)`;
		const started = Date.now();
		try {
			await expect(runMigrations(config(), 400)).rejects.toThrow(
				/^Database migrations did not start: another process held the migrations lock for more than 0\.4 s/
			);
		} finally {
			await holder`select pg_advisory_unlock(${MIGRATIONS_LOCK_ID}::bigint)`;
		}
		expect(Date.now() - started).toBeLessThan(4_000);
		expect(info).toHaveBeenCalledWith('waiting for another process to finish its migrations');
		info.mockRestore();
	}, 20_000);

	it('runs the migrations on a connection with the keepalive parameters', async () => {
		const probe = await migrationFolder([
			`DO $$ BEGIN
				IF current_setting('tcp_keepalives_idle') !~ '^30(s)?$'
					OR current_setting('tcp_keepalives_interval') !~ '^10(s)?$'
					OR current_setting('tcp_keepalives_count') <> '3' THEN
					RAISE EXCEPTION 'keepalive parameters not set';
				END IF;
			END $$;`
		]);
		try {
			await expect(
				runMigrations({ migrationsFolder: probe, migrationsTable: KEEPALIVE_MIGRATIONS_TABLE })
			).resolves.toBeUndefined();
		} finally {
			await rm(probe, { recursive: true, force: true });
			await db.execute(sql.raw(`drop table if exists drizzle."${KEEPALIVE_MIGRATIONS_TABLE}"`));
		}
	});

	it('leaves the app pool without a lock timeout', async () => {
		const [row] = await db.execute<{ lock_timeout: string }>(sql`show lock_timeout`);
		expect(row.lock_timeout).toBe('0');
	});
});
