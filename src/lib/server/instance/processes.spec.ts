import { randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { appProcess } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import {
	AnotherAuthSecret,
	forgetProcess,
	otherProcessRuns,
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

const secretA = 'a'.repeat(64);
const secretB = 'b'.repeat(64);

/** Another app process's row, running with `secret` and last seen `secondsAgo` before now. */
async function otherProcess(secret: string, secondsAgo = 0): Promise<string> {
	const id = randomUUID();
	await db.insert(appProcess).values({
		id,
		secretFingerprint: secretFingerprint(secret),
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
