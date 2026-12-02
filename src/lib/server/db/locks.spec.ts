import postgres from 'postgres';
import { loadEnv } from 'vite';
import { afterEach, expect, it, vi } from 'vitest';
import { logger } from '#lib/server/logger.ts';
import { withAdvisoryLock, withAdvisoryLockIfFree } from './index';

const FIRST = 7_100_499;
const url = loadEnv('test', process.cwd(), '').DATABASE_URL;
const others: postgres.Sql[] = [];

/** Another session on the database, as another process is. */
function session(): postgres.Sql {
	const sql = postgres(url, { max: 1, onnotice: () => {} });
	others.push(sql);
	return sql;
}

afterEach(async () => {
	await Promise.all(others.splice(0).map((sql) => sql.end()));
});

it('answers null at once while another session holds the lock, and runs when it lets go', async () => {
	const other = session();
	await other`select pg_advisory_lock(${FIRST}::int, 30::int)`;
	let ran = false;
	const pass = () => withAdvisoryLockIfFree(FIRST, 30, () => Promise.resolve((ran = true)));
	expect(await pass()).toBeNull();
	expect(ran).toBe(false);
	await other`select pg_advisory_unlock(${FIRST}::int, 30::int)`;
	expect(await pass()).toBe(true);
	// The lock is free again after the run.
	const [row] = await other<{ ok: boolean }[]>`
		select pg_try_advisory_lock(${FIRST}::int, 30::int) as ok`;
	expect(row.ok).toBe(true);
});

it('answers at once while five Stripe waits fill the lock pool and queue', async () => {
	const other = session();
	await other`select pg_advisory_lock(${FIRST}::int, 1::int)`;
	// Five waits for a lock another session holds: four on the lock pool's connections, one queued.
	const busy = [1, 1, 1, 1, 1].map(() => withAdvisoryLock(FIRST, 1, () => Promise.resolve()));
	try {
		await new Promise((resolve) => setTimeout(resolve, 200));
		const answer = await Promise.race([
			withAdvisoryLockIfFree(FIRST, 10, () => Promise.resolve('ran')),
			new Promise((resolve) => setTimeout(resolve, 3_000, 'waited for the pool'))
		]);
		expect(answer).toBe('ran');
	} finally {
		await other`select pg_advisory_unlock(${FIRST}::int, 1::int)`;
		await Promise.all(busy);
	}
});

it('gives the result of the run when releasing the lock fails, and logs it', async () => {
	const other = session();
	const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
	try {
		const result = await withAdvisoryLockIfFree(FIRST, 20, async () => {
			// The connection that holds the lock ends under the run.
			await other`
				select pg_terminate_backend(pid) from pg_locks
				where locktype = 'advisory' and classid = ${FIRST}::oid and objid = 20 and granted`;
			await new Promise((resolve) => setTimeout(resolve, 200));
			return 'result';
		});
		expect(result).toBe('result');
		expect(warn).toHaveBeenCalledOnce();
		expect(warn.mock.calls[0][1]).toContain('not released');
		// The next call has a connection again.
		expect(await withAdvisoryLockIfFree(FIRST, 20, () => Promise.resolve('again'))).toBe('again');
	} finally {
		warn.mockRestore();
	}
});

it('answers null at once while another call of the same process runs', async () => {
	let release!: () => void;
	const running = withAdvisoryLockIfFree(
		FIRST,
		21,
		() => new Promise<string>((resolve) => (release = () => resolve('first')))
	);
	await new Promise((resolve) => setTimeout(resolve, 100));
	expect(await withAdvisoryLockIfFree(FIRST, 22, () => Promise.resolve('second'))).toBeNull();
	release();
	expect(await running).toBe('first');
});
