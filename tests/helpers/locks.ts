import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/*
 * Tools for tests that put two database transactions in a fixed order: `hold` stops the first
 * one on a row it needs, `until` sees in the database that it waits there, and only then the
 * second one starts.
 */

/** Takes locks in a transaction of its own and keeps them until `release`. */
export async function hold(lock: (tx: Tx) => Promise<unknown>): Promise<() => Promise<void>> {
	let locked!: () => void;
	const isLocked = new Promise<void>((resolve) => (locked = resolve));
	let release!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	const holder = db.transaction(async (tx) => {
		await lock(tx);
		locked();
		await released;
	});
	await isLocked;
	return async () => {
		release();
		await holder;
	};
}

/** A call that is running, with whether it has ended and how. */
export function start<T>(run: Promise<T>) {
	const call = {
		done: false,
		result: run.then(
			(value) => ({ ok: true as const, value }),
			(error: unknown) => ({ ok: false as const, error })
		)
	};
	void call.result.then(() => (call.done = true));
	return call;
}

/** How many sessions of the test database wait for a lock. */
export async function waiting(): Promise<number> {
	const [row] = await db.execute<{ n: number }>(
		sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`
	);
	return row.n;
}

export async function until(condition: () => Promise<boolean>): Promise<void> {
	const deadline = Date.now() + 5000;
	while (!(await condition())) {
		if (Date.now() > deadline) throw new Error('timed out');
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
}
