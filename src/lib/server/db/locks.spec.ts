import postgres from 'postgres';
import { loadEnv } from 'vite';
import { afterEach, expect, it } from 'vitest';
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

it('answers at once while four Stripe waits fill the lock pool', async () => {
	const other = session();
	await other`select pg_advisory_lock(${FIRST}::int, 1::int)`;
	// Four waits for a lock another session holds, each on a connection of the lock pool.
	const busy = [1, 1, 1, 1].map(() => withAdvisoryLock(FIRST, 1, () => Promise.resolve()));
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
