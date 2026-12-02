import { hkdfSync, randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { and, eq, sql } from 'drizzle-orm';
import { AUTH_SECRET_FROM_FILE, BETTER_AUTH_SECRET } from '$app/env/private';
import { db, hasCode, LOCK_NOT_AVAILABLE } from '#lib/server/db/index.ts';
import { appProcess } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';

/**
 * Every app process has a row in `app_process` for as long as it runs: a random id, the
 * fingerprint of its auth secret, its host name and when it was last seen, which a timer moves on every
 * `HEARTBEAT_MS`. A row not seen for `STALE_SECONDS`, by the database's clock, belongs to a
 * process that ended without saying so. Starts take turns under the transaction advisory lock
 * `PROCESS_LOCK_ID`.
 */
export const PROCESS_LOCK_ID = 7_100_406;

/** How often a process marks its row as seen. */
export const HEARTBEAT_MS = 20_000;

/** After this long without a heartbeat, a row counts as a process that ended. */
export const STALE_SECONDS = 60;

/** How long a start waits for the other starts' turn under `PROCESS_LOCK_ID` before it fails. */
export const REGISTER_LOCK_TIMEOUT_MS = 10_000;

/** How long the restart after a save of the settings waits for `forgetProcess`. */
export const RESTART_FORGET_WAIT_MS = 1_500;

/** How long the shutdown waits for `forgetProcess`, before it closes the pools. */
export const SHUTDOWN_FORGET_WAIT_MS = 1_000;

// clock_timestamp(): a registration's transaction may wait for its turn, and now() is its start.
const fresh = sql`${appProcess.seenAt} >= clock_timestamp() - make_interval(secs => ${STALE_SECONDS})`;

/** Tells two auth secrets apart and says nothing of them. */
export function secretFingerprint(secret: string): string {
	return Buffer.from(hkdfSync('sha256', secret, '', 'caderno app process', 32)).toString(
		'base64url'
	);
}

export class AnotherAuthSecret extends Error {
	constructor() {
		super(
			'Another app process on this database runs with another auth secret, and this one comes from the settings file: each process generated its own, or their settings files differ. With more than one app process, set BETTER_AUTH_SECRET in the environment of every process and use no settings volume. This process does not start.'
		);
		this.name = 'AnotherAuthSecret';
	}
}

interface Registered {
	id: string;
	fingerprint: string;
	hostName: string;
	timer: ReturnType<typeof setInterval> | null;
	/** The heartbeat that runs now, which `forgetProcess` waits for. */
	beat: Promise<void> | null;
}

// On `globalThis`, so a reload of this module in `vite dev` finds the timer it left instead of
// starting a second one.
const SLOT = Symbol.for('caderno.app-process');
const slots = globalThis as unknown as Record<symbol, Registered | null | undefined>;
const registered = (): Registered | null => slots[SLOT] ?? null;

/**
 * Marks the row as seen now, and puts it back if another process deleted it as stale. A row put
 * back can sit beside a process that registered with another secret meanwhile, which no
 * registration checked: that is logged as an error.
 */
async function heartbeat(current: Registered): Promise<void> {
	const [row] = await db
		.insert(appProcess)
		.values({
			id: current.id,
			secretFingerprint: current.fingerprint,
			hostName: current.hostName,
			seenAt: sql`now()`
		})
		.onConflictDoUpdate({ target: appProcess.id, set: { seenAt: sql`now()` } })
		.returning({ inserted: sql<boolean>`(xmax = 0)` });
	if (!row.inserted) return;
	const [other] = await db
		.select({ id: appProcess.id })
		.from(appProcess)
		.where(sql`${fresh} and ${appProcess.secretFingerprint} <> ${current.fingerprint}`)
		.limit(1);
	if (other) {
		logger.error(
			'two app processes serve this database with different auth secrets: sessions and sign-in codes made by one fail on the other. Set the same BETTER_AUTH_SECRET in the environment of every process.'
		);
	}
}

/**
 * Adds this process's row, after the migrations. The rows of the same host name with the same
 * fingerprint, the previous run of this process, go first, then the stale ones. When the auth secret
 * comes from the settings file and a fresh row has another fingerprint, it throws
 * `AnotherAuthSecret` and adds nothing: sessions signed by one process would fail on the other.
 * A secret from the environment never refuses, so an operator can change it with a rolling
 * update. The wait for the other starts' turn ends after `lockTimeoutMs` with a failed start.
 */
export async function registerProcess({
	secret = BETTER_AUTH_SECRET,
	secretFromFile = AUTH_SECRET_FROM_FILE,
	heartbeatMs = HEARTBEAT_MS,
	lockTimeoutMs = REGISTER_LOCK_TIMEOUT_MS,
	hostName = hostname()
}: {
	secret?: string;
	secretFromFile?: boolean;
	heartbeatMs?: number;
	lockTimeoutMs?: number;
	hostName?: string;
} = {}): Promise<void> {
	if (registered()) return;
	const id = randomUUID();
	const fingerprint = secretFingerprint(secret);
	await db
		.transaction(async (tx) => {
			await tx.execute(sql.raw(`set local lock_timeout = ${Math.trunc(lockTimeoutMs)}`));
			await tx.execute(sql`select pg_advisory_xact_lock(${PROCESS_LOCK_ID}::bigint)`);
			// The row of this host's previous run, left by a crash, is not another process.
			await tx
				.delete(appProcess)
				.where(
					and(eq(appProcess.hostName, hostName), eq(appProcess.secretFingerprint, fingerprint))
				);
			await tx.delete(appProcess).where(sql`not ${fresh}`);
			if (secretFromFile) {
				const [other] = await tx
					.select({ id: appProcess.id })
					.from(appProcess)
					.where(sql`${appProcess.secretFingerprint} <> ${fingerprint}`)
					.limit(1);
				if (other) {
					const refused = new AnotherAuthSecret();
					logger.error({ err: refused }, 'start refused');
					throw refused;
				}
			}
			await tx
				.insert(appProcess)
				.values({ id, secretFingerprint: fingerprint, hostName, seenAt: sql`clock_timestamp()` });
		})
		.catch((error: unknown) => {
			if (!hasCode(error, LOCK_NOT_AVAILABLE)) throw error;
			throw new Error(
				`The app process did not register: another process's start held the process lock for more than ${lockTimeoutMs / 1000} s. The server does not start; the next start tries again.`,
				{ cause: error }
			);
		});
	const current: Registered = { id, fingerprint, hostName, timer: null, beat: null };
	current.timer = setInterval(() => {
		if (current.beat) return;
		current.beat = heartbeat(current)
			.catch((err: unknown) =>
				logger.warn({ err }, 'the app process heartbeat failed; the next one tries again')
			)
			.finally(() => (current.beat = null));
	}, heartbeatMs);
	current.timer.unref();
	slots[SLOT] = current;
}

/** Whether another app process on this database was seen in the last `STALE_SECONDS`. */
export async function otherProcessRuns(): Promise<boolean> {
	const mine = registered()?.id ?? null;
	const [row] = await db.execute<{ other: boolean }>(sql`
		select exists (
			select 1 from ${appProcess}
			where ${fresh} and ${appProcess.id} is distinct from ${mine}::uuid
		) as other`);
	return row.other;
}

/** Stops the heartbeat and deletes this process's row. */
export async function forgetProcess(): Promise<void> {
	const current = registered();
	slots[SLOT] = null;
	if (!current) return;
	if (current.timer) clearInterval(current.timer);
	// A heartbeat that ends after the delete would put the row back.
	await current.beat;
	await db.delete(appProcess).where(eq(appProcess.id, current.id));
}
