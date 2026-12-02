import postgres from 'postgres';
import { loadEnv } from 'vite';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { holdProcessLock, releaseProcessLock, withProcessLockIfFree } from '../instance/processes';
import { withAdvisoryLock } from './index';

// Counts the clients that are made, to show that a pass makes none.
const clients = vi.hoisted(() => ({ made: 0 }));
vi.mock('postgres', async (importOriginal) => {
	const actual = await importOriginal<{ default: (...args: unknown[]) => unknown }>();
	const counted = Object.assign((...args: unknown[]) => {
		clients.made++;
		return actual.default(...args);
	}, actual.default);
	return { ...actual, default: counted };
});

const FIRST = 7_100_499;
const url = loadEnv('test', process.cwd(), '').DATABASE_URL;
const others: postgres.Sql[] = [];

/** Another session on the database, as another process is. */
function session(): postgres.Sql {
	const sql = postgres(url, { max: 1, onnotice: () => {} });
	others.push(sql);
	return sql;
}

beforeAll(async () => {
	await holdProcessLock({ secret: 'l'.repeat(64), secretFromFile: false });
});
afterEach(async () => {
	await Promise.all(others.splice(0).map((sql) => sql.end()));
});
afterAll(releaseProcessLock);

it('answers a lock that is free at once while the lock pool is busy', async () => {
	let release!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	// Four waits fill the lock pool (Stripe's locks take from it).
	const busy = [1, 2, 3, 4].map((second) => withAdvisoryLock(FIRST, second, () => released));
	try {
		const answer = await Promise.race([
			withProcessLockIfFree(FIRST, 10, () => Promise.resolve('ran')),
			new Promise((resolve) => setTimeout(resolve, 3_000, 'waited for the pool'))
		]);
		expect(answer).toBe('ran');
	} finally {
		release();
		await Promise.all(busy);
	}
});

it('answers null at once while this process runs the pass, and frees the lock after the run', async () => {
	let release!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	let held!: () => void;
	const taken = new Promise<void>((resolve) => (held = resolve));
	const first = withProcessLockIfFree(FIRST, 20, async () => {
		held();
		await released;
		return 'first';
	});
	await taken;
	expect(await withProcessLockIfFree(FIRST, 20, () => Promise.resolve('second'))).toBeNull();
	release();
	expect(await first).toBe('first');
	expect(await withProcessLockIfFree(FIRST, 20, () => Promise.resolve('third'))).toBe('third');
});

it('answers null when another process holds the lock, and runs when it lets go', async () => {
	const other = session();
	await other`select pg_advisory_lock(${FIRST}::int, 30::int)`;
	expect(await withProcessLockIfFree(FIRST, 30, () => Promise.resolve('ran'))).toBeNull();
	await other`select pg_advisory_unlock(${FIRST}::int, 30::int)`;
	expect(await withProcessLockIfFree(FIRST, 30, () => Promise.resolve('ran'))).toBe('ran');
});

it('opens no connection for a pass, and the pass runs on the pool', async () => {
	const before = clients.made;
	for (let tick = 0; tick < 5; tick++) {
		expect(await withProcessLockIfFree(FIRST, 40, () => Promise.resolve(tick))).toBe(tick);
	}
	expect(clients.made).toBe(before);
});

it('skips the pass while the process lock is not held', async () => {
	await releaseProcessLock();
	try {
		expect(await withProcessLockIfFree(FIRST, 50, () => Promise.resolve('ran'))).toBeNull();
	} finally {
		await holdProcessLock({ secret: 'l'.repeat(64), secretFromFile: false });
	}
});
