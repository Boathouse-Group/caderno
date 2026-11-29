import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { instance } from '#lib/server/db/schema.ts';
import { instanceState } from '#lib/server/instance/setup.ts';
import { restoreSavedSignups, setAsideSavedSignups, type Query } from './saved-signups';

const query: Query = async (text, params = []) =>
	(await db.$client.unsafe(text, params)) as unknown as never[];

let dir: string;
let file: string;

async function current() {
	const [row] = await db
		.select({ signups: instance.signups, signupAllow: instance.signupAllow })
		.from(instance);
	return row;
}

beforeEach(async () => {
	dir = mkdtempSync(join(tmpdir(), 'saved-signups-'));
	file = join(dir, 'test-results', 'e2e-saved-signups.json');
	await instanceState();
	await db.update(instance).set({ signups: 'invite-only', signupAllow: '@kept.example' });
});

afterEach(async () => {
	rmSync(dir, { recursive: true, force: true });
	await db.update(instance).set({ signups: null, signupAllow: null });
});

describe('the sign-ups saved in the Admin tab during an end-to-end run', () => {
	it('are copied and cleared before the run, and put back after it', async () => {
		await setAsideSavedSignups(query, file);
		expect(await current()).toEqual({ signups: null, signupAllow: null });
		expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
			signups: 'invite-only',
			signup_allow: '@kept.example'
		});

		expect(await restoreSavedSignups(query, file)).toBe(true);
		expect(await current()).toEqual({ signups: 'invite-only', signupAllow: '@kept.example' });
		expect(existsSync(file)).toBe(false);
		// Nothing to put back the second time.
		expect(await restoreSavedSignups(query, file)).toBe(false);
	});

	it('come back from the copy an interrupted run left, before a new copy is made', async () => {
		await setAsideSavedSignups(query, file);
		// The run stops here: no teardown. The next run starts.
		await setAsideSavedSignups(query, file);
		expect(await current()).toEqual({ signups: null, signupAllow: null });
		expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ signup_allow: '@kept.example' });
		await restoreSavedSignups(query, file);
		expect(await current()).toEqual({ signups: 'invite-only', signupAllow: '@kept.example' });
	});

	it('keep what was saved since, and drop a copy that would overwrite it', async () => {
		await setAsideSavedSignups(query, file);
		await db.update(instance).set({ signups: 'open', signupAllow: '@newer.example' });
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(await restoreSavedSignups(query, file)).toBe(false);
		expect(warn).toHaveBeenCalledOnce();
		warn.mockRestore();
		expect(await current()).toEqual({ signups: 'open', signupAllow: '@newer.example' });
		expect(existsSync(file)).toBe(false);
	});

	it('leave no copy when nothing is saved', async () => {
		await db.update(instance).set({ signups: null, signupAllow: null });
		await setAsideSavedSignups(query, file);
		expect(existsSync(file)).toBe(false);
	});
});
