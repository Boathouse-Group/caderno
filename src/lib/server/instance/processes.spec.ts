import { randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import postgres from 'postgres';
import { loadEnv } from 'vite';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { db, hasCode } from '#lib/server/db/index.ts';
import { appProcess } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import {
	AnotherAuthSecret,
	forgetProcess,
	otherProcessRuns,
	PROCESS_LOCK_ID,
	registerProcess,
	secretFingerprint
} from './processes.ts';
import { saveSettingsAction } from './settings-form.ts';
import { restartSoon, runningSettings, settingsCapabilities } from './settings.ts';

const files = vi.hoisted(() => ({
	settings: `${process.env.TMPDIR ?? '/tmp'}/processes-spec-${process.pid}-settings.json`
}));

// A process started by scripts/start.ts: it can save its settings.
vi.mock('$app/env/private', async (importOriginal) => ({
	...(await importOriginal<Record<string, unknown>>()),
	SETTINGS_FILE: files.settings
}));

const url = loadEnv('test', process.cwd(), '').DATABASE_URL;

const secretA = 'a'.repeat(64);
const secretB = 'b'.repeat(64);

/** Another app process's row, running with `secret` and last seen `secondsAgo` before now. */
async function otherProcess(
	secret: string,
	secondsAgo = 0,
	hostName = 'another-host'
): Promise<string> {
	const id = randomUUID();
	await db.insert(appProcess).values({
		id,
		secretFingerprint: secretFingerprint(secret),
		hostName,
		seenAt: sql`now() - make_interval(secs => ${secondsAgo})`
	});
	return id;
}

/** The rows of app processes, by fingerprint. */
async function rows(): Promise<{ id: string; fingerprint: string; seenAt: Date }[]> {
	return db
		.select({
			id: appProcess.id,
			fingerprint: appProcess.secretFingerprint,
			seenAt: appProcess.seenAt
		})
		.from(appProcess);
}

/** The settings form of the instance, saved with the values it shows. */
function save() {
	const data = new FormData();
	for (const [key, value] of Object.entries(runningSettings())) data.set(key, String(value));
	const request = new Request('http://localhost/settings/admin', { method: 'POST', body: data });
	return saveSettingsAction(request, (origin) => origin);
}

afterEach(async () => {
	vi.restoreAllMocks();
	await forgetProcess();
	await db.delete(appProcess);
	rmSync(files.settings, { force: true });
});

afterAll(() => rmSync(files.settings, { force: true }));

describe('the app process row', () => {
	it('tells two secrets apart without storing them', () => {
		expect(secretFingerprint(secretA)).not.toBe(secretFingerprint(secretB));
		expect(secretFingerprint(secretA)).toBe(secretFingerprint(secretA));
		expect(secretFingerprint(secretA)).not.toContain('a'.repeat(8));
	});

	it('refuses to start with a secret from the settings file beside a process with another secret', async () => {
		const logged = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
		const other = await otherProcess(secretA);
		await expect(registerProcess({ secret: secretB, secretFromFile: true })).rejects.toThrow(
			AnotherAuthSecret
		);
		expect(logged).toHaveBeenCalledOnce();
		expect((await rows()).map((row) => row.id)).toEqual([other]);
	});

	it('ignores and deletes the row of a process not seen for a minute', async () => {
		await otherProcess(secretA, 61);
		await registerProcess({ secret: secretB, secretFromFile: true });
		const left = await rows();
		expect(left).toHaveLength(1);
		expect(left[0].fingerprint).toBe(secretFingerprint(secretB));
	});

	it('starts with a secret from the environment beside a process with another secret', async () => {
		await otherProcess(secretA);
		await registerProcess({ secret: secretB, secretFromFile: false });
		expect((await rows()).map((row) => row.fingerprint).sort()).toEqual(
			[secretFingerprint(secretA), secretFingerprint(secretB)].sort()
		);
	});

	it('starts with a secret from the settings file beside a process with the same secret', async () => {
		await otherProcess(secretA);
		await registerProcess({ secret: secretA, secretFromFile: true });
		expect(await rows()).toHaveLength(2);
	});

	it('sees another process, and neither this one nor one not seen for a minute', async () => {
		await registerProcess({ secret: secretA, secretFromFile: true });
		expect(await otherProcessRuns()).toBe(false);
		await otherProcess(secretA, 61);
		expect(await otherProcessRuns()).toBe(false);
		await otherProcess(secretA, 30);
		expect(await otherProcessRuns()).toBe(true);
	});

	it('marks its row as seen on its timer, and puts it back when it was deleted', async () => {
		await registerProcess({ secret: secretA, secretFromFile: false, heartbeatMs: 100 });
		await db.update(appProcess).set({ seenAt: sql`now() - interval '50 seconds'` });
		const [old] = await rows();
		await vi.waitFor(async () => expect((await rows())[0].seenAt > old.seenAt).toBe(true));

		await db.delete(appProcess).where(eq(appProcess.id, old.id));
		await vi.waitFor(async () => expect((await rows()).map((row) => row.id)).toEqual([old.id]));
	});

	it('deletes its row when it is forgotten, and its timer puts nothing back', async () => {
		await registerProcess({ secret: secretA, secretFromFile: false, heartbeatMs: 50 });
		expect(await rows()).toHaveLength(1);
		await forgetProcess();
		expect(await rows()).toHaveLength(0);
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(await rows()).toHaveLength(0);
	});

	it('registers once when the module is loaded again', async () => {
		await registerProcess({ secret: secretA, secretFromFile: false });
		vi.resetModules();
		const reloaded = await import('./processes.ts');
		await reloaded.registerProcess({ secret: secretA, secretFromFile: false });
		expect(await rows()).toHaveLength(1);
		expect(await reloaded.otherProcessRuns()).toBe(false);
	});

	it('deletes its row before it exits to restart with saved settings', async () => {
		await registerProcess({ secret: secretA, secretFromFile: false });
		vi.spyOn(logger, 'info').mockImplementation(() => undefined);
		const exited = vi.fn();
		vi.spyOn(process, 'exit').mockImplementation(((code: number) => {
			exited(code);
		}) as typeof process.exit);
		const canRestart = settingsCapabilities.canRestart;
		settingsCapabilities.canRestart = true;
		try {
			expect(restartSoon()).toBe(true);
			await vi.waitFor(() => expect(exited).toHaveBeenCalled(), { timeout: 3_000 });
		} finally {
			settingsCapabilities.canRestart = canRestart;
		}
		expect(await rows()).toHaveLength(0);
	});

	it('exits to restart even when deleting its row waits on a lock', async () => {
		await registerProcess({ secret: secretA, secretFromFile: false });
		vi.spyOn(logger, 'info').mockImplementation(() => undefined);
		const warned = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		const exited = vi.fn();
		vi.spyOn(process, 'exit').mockImplementation(((code: number) => {
			exited(code);
		}) as typeof process.exit);
		const canRestart = settingsCapabilities.canRestart;
		settingsCapabilities.canRestart = true;
		// A transaction of another session holds the row, so the delete waits.
		const holder = postgres(url, { max: 1, onnotice: () => {} });
		let release!: () => void;
		let locked!: () => void;
		const lockTaken = new Promise<void>((resolve) => (locked = resolve));
		const transaction = holder.begin(async (tx) => {
			await tx`select 1 from app_process for update`;
			locked();
			await new Promise<void>((resolve) => (release = resolve));
		});
		await lockTaken;
		try {
			expect(restartSoon()).toBe(true);
			await vi.waitFor(() => expect(exited).toHaveBeenCalled(), { timeout: 4_000 });
			expect(warned).toHaveBeenCalledWith('the app process row was not deleted in time');
		} finally {
			settingsCapabilities.canRestart = canRestart;
			release();
			await transaction;
			await holder.end();
		}
	});

	it('logs an error when its row comes back beside a process with another secret', async () => {
		const logged = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
		await registerProcess({ secret: secretA, secretFromFile: false, heartbeatMs: 100 });
		const [mine] = await rows();
		await otherProcess(secretB);
		await db.delete(appProcess).where(eq(appProcess.id, mine.id));
		await vi.waitFor(async () => expect((await rows()).map((row) => row.id)).toContain(mine.id));
		await vi.waitFor(() =>
			expect(logged).toHaveBeenCalledWith(expect.stringContaining('different auth secrets'))
		);
	});

	it('logs nothing when its row comes back beside a process with the same secret', async () => {
		const logged = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
		await registerProcess({ secret: secretA, secretFromFile: false, heartbeatMs: 100 });
		const [mine] = await rows();
		await otherProcess(secretA);
		await db.delete(appProcess).where(eq(appProcess.id, mine.id));
		await vi.waitFor(async () => expect((await rows()).map((row) => row.id)).toContain(mine.id));
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(logged).not.toHaveBeenCalled();
	});

	it('fails the start when the other starts hold their turn for longer than the lock timeout', async () => {
		const holder = postgres(url, { max: 1, onnotice: () => {} });
		await holder`select pg_advisory_lock(${PROCESS_LOCK_ID}::bigint)`;
		try {
			const started = Date.now();
			const failure: unknown = await registerProcess({
				secret: secretA,
				secretFromFile: false,
				lockTimeoutMs: 300
			}).catch((error: unknown) => error);
			expect(failure).toBeInstanceOf(Error);
			expect((failure as Error).message).toMatch(/held the process lock/);
			expect(hasCode(failure, '55P03')).toBe(true);
			expect(Date.now() - started).toBeLessThan(3_000);
			expect(await rows()).toHaveLength(0);
		} finally {
			await holder.end();
		}
	});
});

describe('the row of the previous run', () => {
	it('is taken over when it has the same host name and secret, and a save then succeeds', async () => {
		await otherProcess(secretA, 5, 'this-host');
		await registerProcess({ secret: secretA, secretFromFile: true, hostName: 'this-host' });
		expect(await rows()).toHaveLength(1);
		expect(await otherProcessRuns()).toBe(false);
		expect((await save()).saved).toBe(true);
	});

	it('is not taken over when the secret is another, and a start with a file secret is refused', async () => {
		vi.spyOn(logger, 'error').mockImplementation(() => undefined);
		const other = await otherProcess(secretA, 5, 'this-host');
		await expect(
			registerProcess({ secret: secretB, secretFromFile: true, hostName: 'this-host' })
		).rejects.toThrow(AnotherAuthSecret);
		expect((await rows()).map((row) => row.id)).toEqual([other]);
	});

	it('is not taken over when the host name is another, and the row still blocks a save', async () => {
		await registerProcess({ secret: secretA, secretFromFile: false, hostName: 'this-host' });
		await otherProcess(secretA, 5, 'another-host');
		expect(await rows()).toHaveLength(2);
		const outcome = await save();
		expect(outcome.saved).toBe(false);
		expect(JSON.stringify(outcome.response)).toContain('other-processes');
	});
});

describe('saving the instance settings', () => {
	it('is refused while another process serves the same database, and saves nothing', async () => {
		await registerProcess({ secret: secretA, secretFromFile: false });
		await otherProcess(secretA);
		const outcome = await save();
		expect(outcome.saved).toBe(false);
		expect(JSON.stringify(outcome.response)).toContain('other-processes');
		expect(existsSync(files.settings)).toBe(false);
	});

	it('saves when this process is the only one', async () => {
		await registerProcess({ secret: secretA, secretFromFile: false });
		const outcome = await save();
		expect(outcome.saved).toBe(true);
		expect(existsSync(files.settings)).toBe(true);
	});
});
