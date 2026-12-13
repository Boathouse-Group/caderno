import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/*
 * Tools for tests that put two database transactions in a fixed order: `hold` stops the first
 * one on a row it needs, `until` sees in the database that it waits there, and only then the
 * second one starts.
 */

/** The database sessions of the transactions that `hold` keeps open. */
const holders = new Set<number>();

/**
 * Takes locks in a transaction of its own and keeps them until `release`. `open` opens the
 * transaction: one of the app's own functions, to hold what that one takes.
 */
export async function hold(
	lock: (tx: Tx) => Promise<unknown>,
	open: (change: (tx: Tx) => Promise<void>) => Promise<void> = (change) => db.transaction(change)
): Promise<() => Promise<void>> {
	let locked!: () => void;
	const isLocked = new Promise<void>((resolve) => (locked = resolve));
	let release!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	const holder = open(async (tx) => {
		const [session] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
		await lock(tx);
		holders.add(session.pid);
		locked();
		await released;
		holders.delete(session.pid);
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

/** How many sessions wait for a transaction that `hold` keeps open, or for one that waits for it. */
export async function waiting(): Promise<number> {
	const held = JSON.stringify([...holders]);
	const [row] = await db.execute<{ n: number }>(sql`
		with recursive
			waits as (select pid, pg_blocking_pids(pid) as blocked_by from pg_stat_activity
				where datname = current_database() and wait_event_type = 'Lock'),
			behind(pid) as (
				select value::int from jsonb_array_elements_text(${held}::jsonb)
				union
				select waits.pid from waits join behind on behind.pid = any(waits.blocked_by)
			)
		select count(*)::int as n from behind join waits using (pid)`);
	return row.n;
}

export async function until(condition: () => Promise<boolean>): Promise<void> {
	const deadline = Date.now() + 5000;
	while (!(await condition())) {
		if (Date.now() > deadline) throw new Error('timed out');
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
}
