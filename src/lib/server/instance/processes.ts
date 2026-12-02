import { hkdfSync } from 'node:crypto';
import postgres from 'postgres';
import { AUTH_SECRET_FROM_FILE, BETTER_AUTH_SECRET, DATABASE_URL } from '$app/env/private';
import { KEEPALIVE_PARAMETERS } from '#lib/server/db/keepalive.ts';
import { logger } from '#lib/server/logger.ts';

/**
 * Every app process holds a shared session advisory lock (`PROCESS_LOCK_ID`, a number of its
 * auth secret) for as long as it runs, on a connection of its own. Other processes on the same
 * database see it in `pg_locks`. (`PROCESS_LOCK_ID`, 0) orders the starts. The lock tells what
 * it can: a connection that breaks loses it, and a check every `LOCK_CHECK_MS` (and
 * `otherProcessRuns`) takes it again; the server keeps the lock of a process that died until its
 * keepalive probes (`KEEPALIVE_PARAMETERS`) find the connection gone.
 *
 * The connection is idle between checks, so it also carries the try-lock of the background
 * pass (`withProcessLockIfFree`): the pass itself runs on the normal pool.
 */
export const PROCESS_LOCK_ID = 7_100_406;

/** How often a process checks that it still holds its lock, and takes it again when it does not. */
export const LOCK_CHECK_MS = 30_000;

/** How long a statement on the lock's connection may run, so a dead peer cannot hang a check. */
export const LOCK_STATEMENT_TIMEOUT_MS = 5_000;

/** SQLSTATE `query_canceled`, which a statement fails with when `statement_timeout` ends it. */
const QUERY_CANCELED = '57014';

/** A number of the auth secret, never 0, that tells two secrets apart and says nothing of it. */
export function secretNumber(secret: string): number {
	const bytes = Buffer.from(hkdfSync('sha256', secret, '', 'process-lock', 4));
	return bytes.readUInt32BE(0) % 0x7fff_ffff || 1;
}

export class AnotherAuthSecret extends Error {
	constructor() {
		super(
			'Another app process on this database runs with another auth secret, and this one comes from the settings file: each process generated its own, or their settings files differ. With more than one app process, set BETTER_AUTH_SECRET in the environment of every process and use no settings volume. This process does not start.'
		);
		this.name = 'AnotherAuthSecret';
	}
}

/** What this process holds: its connection, the backend that has the lock, and the lock's keys. */
interface Held {
	sql: postgres.Sql;
	pid: number;
	lockId: number;
	mine: number;
	/** The last check could not confirm the lock; the next one takes it again. */
	lost: boolean;
	closed: boolean;
	timer: ReturnType<typeof setInterval> | null;
	/** The pass locks this process holds, which a second try on the same session would not refuse. */
	passes: Set<string>;
}

// On `globalThis`, so a reload of this module in `vite dev` finds the connection it left
// instead of leaking it and seeing its own lock as another process's.
const SLOT = Symbol.for('caderno.process-lock');
const slots = globalThis as unknown as Record<symbol, Held | null | undefined>;
const held = (): Held | null => slots[SLOT] ?? null;

interface ProcessOptions {
	secret?: string;
	/** Whether the secret comes from the settings file; one from the environment always starts. */
	secretFromFile?: boolean;
	lockId?: number;
	checkEveryMs?: number;
	statementTimeoutMs?: number;
}

/**
 * Takes this process's lock, after the other processes' starts. When the auth secret comes from
 * the settings file and another process holds the lock with another secret, it throws
 * `AnotherAuthSecret` and holds nothing: sessions signed by one process would fail on the other.
 * A secret from the environment never refuses, so an operator can change it with a rolling update.
 */
export async function holdProcessLock({
	secret = BETTER_AUTH_SECRET,
	secretFromFile = AUTH_SECRET_FROM_FILE,
	lockId = PROCESS_LOCK_ID,
	checkEveryMs = LOCK_CHECK_MS,
	statementTimeoutMs = LOCK_STATEMENT_TIMEOUT_MS
}: ProcessOptions = {}): Promise<void> {
	if (held()) return;
	const mine = secretNumber(secret);
	// One connection that stays open: the lock lives as long as it does.
	const sql = postgres(DATABASE_URL, {
		max: 1,
		max_lifetime: null,
		onnotice: () => {},
		connection: { ...KEEPALIVE_PARAMETERS, statement_timeout: statementTimeoutMs }
	});
	try {
		const pid = await sql.begin(async (tx) => {
			await tx`select pg_advisory_xact_lock(${lockId}::int, 0)`;
			if (secretFromFile) {
				const others = await tx<{ n: number }[]>`
					select count(*)::int as n from pg_locks
					where locktype = 'advisory' and objsubid = 2 and granted
						and database = (select oid from pg_database where datname = current_database())
						and classid = ${lockId}::oid and objid not in (0, ${mine}::oid)`;
				if (others[0].n > 0) throw new AnotherAuthSecret();
			}
			const [row] = await tx<{ pid: number }[]>`
				select pg_advisory_lock_shared(${lockId}::int, ${mine}::int), pg_backend_pid() as pid`;
			return row.pid;
		});
		const current: Held = {
			sql,
			pid,
			lockId,
			mine,
			lost: false,
			closed: false,
			timer: null,
			passes: new Set()
		};
		slots[SLOT] = current;
		watchLock(current, checkEveryMs);
	} catch (error) {
		await sql.end();
		throw error;
	}
}

/** One timer per process: it lives in the slot, which a reload of the module finds again. */
function watchLock(current: Held, everyMs: number): void {
	let checking = false;
	current.timer = setInterval(() => {
		if (checking || current.closed) return;
		checking = true;
		keepLock(current)
			.catch((err) =>
				logger.warn({ err }, 'the process lock could not be checked; the next check tries again')
			)
			.finally(() => (checking = false));
	}, everyMs);
	current.timer.unref();
}

function hasCode(error: unknown, code: string): boolean {
	return (error as { code?: unknown } | null)?.code === code;
}

/**
 * Takes the lock again when its connection broke and postgres.js opened a new one, which holds
 * nothing. Tries a second time when the first query met the dead connection, and not after a
 * statement timeout: a peer that does not answer is tried again at the next check. A check that
 * fails leaves the lock marked lost until one succeeds.
 */
async function keepLock(current: Held): Promise<void> {
	for (let attempt = 1; ; attempt++) {
		try {
			const [row] = await current.sql<{ held: boolean; pid: number }[]>`
				select exists (
					select 1 from pg_locks
					where locktype = 'advisory' and objsubid = 2 and granted and pid = pg_backend_pid()
						and database = (select oid from pg_database where datname = current_database())
						and classid = ${current.lockId}::oid and objid = ${current.mine}::oid
				) as held, pg_backend_pid() as pid`;
			if (!row.held) {
				await current.sql`select pg_advisory_lock_shared(${current.lockId}::int, ${current.mine}::int)`;
				logger.warn('the process lock was lost with its connection and is held again');
			}
			current.pid = row.pid;
			current.lost = false;
			return;
		} catch (error) {
			current.lost = true;
			if (attempt >= 2 || held() !== current || hasCode(error, QUERY_CANCELED)) throw error;
		}
	}
}

/**
 * Runs `pass` while this process holds the session advisory lock (`first`, `second`) and answers
 * null at once when another process holds it, or when this process's lock connection is not
 * available (lost and not yet taken again). The lock sits on the process lock's connection, which
 * stays open and idle, so no connection is opened per call and `pass` queries on the normal
 * pool. The lock ends with the pass, or with the connection.
 */
export async function withProcessLockIfFree<T>(
	first: number,
	second: number,
	pass: () => Promise<T>
): Promise<T | null> {
	const current = held();
	const key = `${first}:${second}`;
	if (!current || current.lost || current.passes.has(key)) return null;
	current.passes.add(key);
	try {
		try {
			const [row] = await current.sql<{ ok: boolean; pid: number }[]>`
				select pg_try_advisory_lock(${first}::int, ${second}::int) as ok, pg_backend_pid() as pid`;
			if (row.pid !== current.pid) {
				// A new connection after a break: it holds no process lock, and the next check takes it.
				current.lost = true;
				await current.sql`select pg_advisory_unlock(${first}::int, ${second}::int)`;
				return null;
			}
			if (!row.ok) return null;
		} catch (err) {
			current.lost = true;
			logger.warn({ err }, 'the process lock connection is not available; the pass is skipped');
			return null;
		}
		try {
			return await pass();
		} finally {
			// A connection that broke meanwhile has let go of the lock already.
			await current.sql`select pg_advisory_unlock(${first}::int, ${second}::int)`.catch(() => {
				current.lost = true;
			});
		}
	} finally {
		current.passes.delete(key);
	}
}

/** Whether another app process on this database holds its lock now. */
export async function otherProcessRuns(lockId = PROCESS_LOCK_ID): Promise<boolean> {
	const current = held();
	if (current) await keepLock(current);
	const sql = current?.sql ?? postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
	try {
		const [row] = await sql<{ n: number }[]>`
			select count(*)::int as n from pg_locks
			where locktype = 'advisory' and objsubid = 2 and granted
				and database = (select oid from pg_database where datname = current_database())
				and classid = ${lockId}::oid and objid <> 0 and pid <> ${current?.pid ?? 0}`;
		return row.n > 0;
	} finally {
		if (!current) await sql.end();
	}
}

/** Lets go of this process's lock and its connection. */
export async function releaseProcessLock(): Promise<void> {
	const current = held();
	slots[SLOT] = null;
	if (!current) return;
	current.closed = true;
	if (current.timer) clearInterval(current.timer);
	await current.sql.end({ timeout: 2 });
}
