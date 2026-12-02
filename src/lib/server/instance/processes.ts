import { hkdfSync, randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { AUTH_SECRET_FROM_FILE, BETTER_AUTH_SECRET } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { appProcess } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';

/**
 * Every app process has a row in `app_process` for as long as it runs: a random id, the
 * fingerprint of its auth secret and when it was last seen, which a timer moves on every
 * `HEARTBEAT_MS`. A row not seen for `STALE_SECONDS`, by the database's clock, belongs to a
 * process that ended without saying so. Starts take turns under the transaction advisory lock
 * `PROCESS_LOCK_ID`.
 */
export const PROCESS_LOCK_ID = 7_100_406;

/** How often a process marks its row as seen. */
export const HEARTBEAT_MS = 20_000;

/** After this long without a heartbeat, a row counts as a process that ended. */
export const STALE_SECONDS = 60;

const fresh = sql`${appProcess.seenAt} >= now() - make_interval(secs => ${STALE_SECONDS})`;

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
	timer: ReturnType<typeof setInterval> | null;
	/** The heartbeat that runs now, which `forgetProcess` waits for. */
	beat: Promise<void> | null;
}

// On `globalThis`, so a reload of this module in `vite dev` finds the timer it left instead of
// starting a second one.
const SLOT = Symbol.for('caderno.app-process');
const slots = globalThis as unknown as Record<symbol, Registered | null | undefined>;
const registered = (): Registered | null => slots[SLOT] ?? null;

/** Marks the row as seen now, and puts it back if another process deleted it as stale. */
async function heartbeat(current: Registered): Promise<void> {
	await db
		.insert(appProcess)
		.values({ id: current.id, secretFingerprint: current.fingerprint, seenAt: sql`now()` })
		.onConflictDoUpdate({ target: appProcess.id, set: { seenAt: sql`now()` } });
}

/**
 * Adds this process's row, after the migrations. Stale rows go first. When the auth secret
 * comes from the settings file and a fresh row has another fingerprint, it throws
 * `AnotherAuthSecret` and adds nothing: sessions signed by one process would fail on the other.
 * A secret from the environment never refuses, so an operator can change it with a rolling
 * update.
 */
export async function registerProcess({
	secret = BETTER_AUTH_SECRET,
	secretFromFile = AUTH_SECRET_FROM_FILE,
	heartbeatMs = HEARTBEAT_MS
}: { secret?: string; secretFromFile?: boolean; heartbeatMs?: number } = {}): Promise<void> {
	if (registered()) return;
	const id = randomUUID();
	const fingerprint = secretFingerprint(secret);
	await db.transaction(async (tx) => {
		await tx.execute(sql`select pg_advisory_xact_lock(${PROCESS_LOCK_ID}::bigint)`);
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
		await tx.insert(appProcess).values({ id, secretFingerprint: fingerprint, seenAt: sql`now()` });
	});
	const current: Registered = { id, fingerprint, timer: null, beat: null };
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
