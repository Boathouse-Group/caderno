import { beforeEach, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ order: [] as string[], lockFails: false }));

vi.mock('#lib/server/instance/processes.ts', async (importOriginal) => ({
	...(await importOriginal<Record<string, unknown>>()),
	holdProcessLock: () => {
		calls.order.push('lock');
		return calls.lockFails ? Promise.reject(new Error('refused')) : Promise.resolve();
	}
}));
vi.mock('#lib/server/db/index.ts', async (importOriginal) => ({
	...(await importOriginal<Record<string, unknown>>()),
	runMigrations: () => {
		calls.order.push('migrations');
		return Promise.reject(new Error('the migrations ran'));
	}
}));

beforeEach(() => {
	calls.order = [];
	calls.lockFails = false;
});

// Loading hooks.server.ts imports the whole server graph.
it('takes the process lock before it runs the migrations', { timeout: 30_000 }, async () => {
	const { init } = await import('./hooks.server');
	await expect(init()).rejects.toThrow('the migrations ran');
	expect(calls.order).toEqual(['lock', 'migrations']);
});

it('migrates nothing when the process lock refuses the start', async () => {
	calls.lockFails = true;
	const { init } = await import('./hooks.server');
	await expect(init()).rejects.toThrow('refused');
	expect(calls.order).toEqual(['lock']);
});
