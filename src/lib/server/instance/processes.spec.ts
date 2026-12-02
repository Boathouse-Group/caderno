import { existsSync, rmSync } from 'node:fs';
import postgres from 'postgres';
import { loadEnv } from 'vite';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
	AnotherAuthSecret,
	holdProcessLock,
	otherProcessRuns,
	PROCESS_LOCK_ID,
	releaseProcessLock,
	secretNumber,
	withProcessLockIfFree
} from './processes.ts';
import { saveSettingsAction } from './settings-form.ts';
import { runningSettings } from './settings.ts';

const files = vi.hoisted(() => ({
	settings: `${process.env.TMPDIR ?? '/tmp'}/processes-spec-${process.pid}-settings.json`
}));

// A process started by scripts/start.ts: it can save its settings.
vi.mock('$app/env/private', async (importOriginal) => ({
	...(await importOriginal<Record<string, unknown>>()),
	SETTINGS_FILE: files.settings
}));

const url = loadEnv('test', process.cwd(), '').DATABASE_URL;
const others: postgres.Sql[] = [];

/** Another app process on the same database, running with `secret`. */
async function otherProcess(secret: string): Promise<void> {
	const sql = postgres(url, { max: 1, onnotice: () => {} });
	others.push(sql);
	await sql`select pg_advisory_lock_shared(${PROCESS_LOCK_ID}::int, ${secretNumber(secret)}::int)`;
}

/** The sessions that hold the process lock with this secret. */
async function holders(secret: string): Promise<number> {
	const sql = postgres(url, { max: 1, onnotice: () => {} });
	try {
		const [row] = await sql<{ n: number }[]>`
			select count(*)::int as n from pg_locks
			where locktype = 'advisory' and objsubid = 2 and granted and mode = 'ShareLock'
				and classid = ${PROCESS_LOCK_ID}::oid and objid = ${secretNumber(secret)}::oid`;
		return row.n;
	} finally {
		await sql.end();
	}
}

const secretA = 'a'.repeat(64);
const secretB = 'b'.repeat(64);

/** Ends the backend that holds the lock for `secret`, as a restart of the database does. */
async function terminateHolder(secret: string): Promise<void> {
	const admin = postgres(url, { max: 1, onnotice: () => {} });
	others.push(admin);
	await admin`
		select pg_terminate_backend(pid) from pg_locks
		where locktype = 'advisory' and objsubid = 2 and classid = ${PROCESS_LOCK_ID}::oid
			and objid = ${secretNumber(secret)}::oid`;
}

// The slot that processes.ts keeps its state in.
const SLOT = Symbol.for('caderno.process-lock');
const slots = globalThis as unknown as Record<symbol, unknown>;
const heldState = () => slots[SLOT] as { sql: postgres.Sql; lost: boolean };

/** Runs `run` as a second process: one that holds nothing yet, while the first one keeps its lock. */
async function asAnotherProcess<T>(run: () => Promise<T>): Promise<T> {
	const first = slots[SLOT];
	slots[SLOT] = null;
	try {
		return await run();
	} finally {
		await releaseProcessLock();
		slots[SLOT] = first;
	}
}

/** The settings form of the instance, saved with the values it shows. */
function save() {
	const data = new FormData();
	for (const [key, value] of Object.entries(runningSettings())) data.set(key, String(value));
	const request = new Request('http://localhost/settings/admin', { method: 'POST', body: data });
	return saveSettingsAction(request, (origin) => origin);
}

afterEach(async () => {
	await releaseProcessLock();
	await Promise.all(others.splice(0).map((sql) => sql.end()));
	rmSync(files.settings, { force: true });
});

afterAll(() => rmSync(files.settings, { force: true }));

describe('the process lock', () => {
	it('tells two secrets apart with a positive number', () => {
		expect(secretNumber(secretA)).not.toBe(secretNumber(secretB));
		for (const secret of [secretA, secretB]) {
			expect(secretNumber(secret)).toBeGreaterThan(0);
			expect(secretNumber(secret)).toBeLessThan(2 ** 31);
		}
	});

	it('refuses to start with a secret from the settings file beside a process with another secret', async () => {
		await otherProcess(secretA);
		await expect(holdProcessLock({ secret: secretB, secretFromFile: true })).rejects.toThrow(
			AnotherAuthSecret
		);
		expect(await holders(secretB)).toBe(0);
	});

	it('starts with a secret from the environment beside a process with another secret', async () => {
		await otherProcess(secretA);
		await holdProcessLock({ secret: secretB, secretFromFile: false });
		expect(await holders(secretB)).toBe(1);
	});

	it('starts with a secret from the settings file beside a process with the same secret', async () => {
		await otherProcess(secretA);
		await holdProcessLock({ secret: secretA, secretFromFile: true });
		expect(await holders(secretA)).toBe(2);
	});

	it('sees another process, and not this one', async () => {
		await holdProcessLock({ secret: secretA, secretFromFile: true });
		expect(await otherProcessRuns()).toBe(false);
		await otherProcess(secretA);
		expect(await otherProcessRuns()).toBe(true);
	});

	it('takes its lock again when its connection was terminated', async () => {
		await holdProcessLock({ secret: secretA, secretFromFile: true });
		expect(await holders(secretA)).toBe(1);

		// A database restart or a terminated backend ends the connection; postgres.js opens a new one
		// quietly, which holds nothing.
		const admin = postgres(url, { max: 1, onnotice: () => {} });
		others.push(admin);
		await admin`
			select pg_terminate_backend(pid) from pg_locks
			where locktype = 'advisory' and objsubid = 2 and classid = ${PROCESS_LOCK_ID}::oid
				and objid = ${secretNumber(secretA)}::oid`;
		await vi.waitFor(async () => expect(await holders(secretA)).toBe(0));

		// The check sees this process again and does not count it as another one.
		expect(await otherProcessRuns()).toBe(false);
		expect(await holders(secretA)).toBe(1);
		await otherProcess(secretA);
		expect(await otherProcessRuns()).toBe(true);
	});

	it('takes its lock again on its own timer, so another process is refused meanwhile', async () => {
		// Process B, whose timer checks every 100 ms.
		await holdProcessLock({ secret: secretB, secretFromFile: false, checkEveryMs: 100 });
		await terminateHolder(secretB);
		await vi.waitFor(async () => expect(await holders(secretB)).toBe(0));
		// Nothing asks: the timer alone takes the lock again.
		await vi.waitFor(async () => expect(await holders(secretB)).toBe(1), { timeout: 5_000 });

		// Process A, started after the break and sharing the database.
		await asAnotherProcess(async () => {
			await expect(holdProcessLock({ secret: secretA, secretFromFile: true })).rejects.toThrow(
				AnotherAuthSecret
			);
			await holdProcessLock({ secret: secretA, secretFromFile: false });
			const outcome = await save();
			expect(outcome.saved).toBe(false);
			expect(JSON.stringify(outcome.response)).toContain('other-processes');
		});
		expect(existsSync(files.settings)).toBe(false);
	});

	it('ends a statement of the check after the statement timeout and tries again at the next check', async () => {
		await holdProcessLock({
			secret: secretA,
			secretFromFile: false,
			checkEveryMs: 400,
			statementTimeoutMs: 200
		});
		const current = heldState();
		await expect(current.sql`select pg_sleep(2)`).rejects.toMatchObject({ code: '57014' });

		// A lost lock that another session holds exclusively cannot be taken again: the check waits
		// for it, hits the timeout and leaves the lock marked lost, without hanging.
		await terminateHolder(secretA);
		await vi.waitFor(async () => expect(await holders(secretA)).toBe(0));
		const blocker = postgres(url, { max: 1, onnotice: () => {} });
		others.push(blocker);
		await blocker`select pg_advisory_lock(${PROCESS_LOCK_ID}::int, ${secretNumber(secretA)}::int)`;
		await vi.waitFor(() => expect(current.lost).toBe(true), { timeout: 5_000 });
		expect(await holders(secretA)).toBe(0);
		expect(await withProcessLockIfFree(7_100_498, 1, () => Promise.resolve('ran'))).toBeNull();

		await blocker`select pg_advisory_unlock(${PROCESS_LOCK_ID}::int, ${secretNumber(secretA)}::int)`;
		await vi.waitFor(async () => expect(await holders(secretA)).toBe(1), { timeout: 5_000 });
		expect(current.lost).toBe(false);
		expect(await withProcessLockIfFree(7_100_498, 1, () => Promise.resolve('ran'))).toBe('ran');
	});

	it('holds one connection when the module is loaded again', async () => {
		await holdProcessLock({ secret: secretA, secretFromFile: true });
		vi.resetModules();
		const reloaded = await import('./processes.ts');
		await reloaded.holdProcessLock({ secret: secretA, secretFromFile: true });
		expect(await holders(secretA)).toBe(1);
		expect(await reloaded.otherProcessRuns()).toBe(false);
	});
});

describe('saving the instance settings', () => {
	it('is refused while another process serves the same database, and saves nothing', async () => {
		await holdProcessLock({ secret: secretA, secretFromFile: false });
		await otherProcess(secretA);
		const outcome = await save();
		expect(outcome.saved).toBe(false);
		expect(JSON.stringify(outcome.response)).toContain('other-processes');
		expect(existsSync(files.settings)).toBe(false);
	});

	it('saves when this process is the only one', async () => {
		await holdProcessLock({ secret: secretA, secretFromFile: false });
		const outcome = await save();
		expect(outcome.saved).toBe(true);
		expect(existsSync(files.settings)).toBe(true);
	});
});
