import { expect, it, vi } from 'vitest';
import type { ShutdownSteps } from '#lib/server/shutdown.ts';

const calls = vi.hoisted(() => ({ order: [] as string[], steps: null as ShutdownSteps | null }));

vi.mock('$app/env/private', async (importOriginal) => ({
	...(await importOriginal<Record<string, unknown>>()),
	EMAIL_SCHEDULER: false
}));
vi.mock('#lib/server/db/index.ts', async (importOriginal) => ({
	...(await importOriginal<Record<string, unknown>>()),
	runMigrations: () => {
		calls.order.push('migrations');
		return Promise.resolve();
	},
	closeDatabase: () => {
		calls.order.push('close the pools');
		return Promise.resolve();
	}
}));
vi.mock('#lib/server/instance/processes.ts', async (importOriginal) => ({
	...(await importOriginal<Record<string, unknown>>()),
	registerProcess: () => {
		calls.order.push('register');
		return Promise.resolve();
	},
	forgetProcess: async () => {
		calls.order.push('forget');
		await new Promise((resolve) => setTimeout(resolve, 50));
		calls.order.push('forgotten');
	}
}));
// The test setup's mail mock has no transport state; init reads it.
vi.mock('#lib/server/mail.ts', () => ({ logOnlyMail: false, sendMail: () => Promise.resolve() }));
vi.mock('#lib/server/shutdown.ts', () => ({
	shutDownOnSignal: (steps: ShutdownSteps) => {
		calls.steps = steps;
	}
}));

// Loading hooks.server.ts imports the whole server graph.
it(
	'registers the process after the migrations, and forgets it before it closes the pools',
	{ timeout: 30_000 },
	async () => {
		const { init } = await import('./hooks.server');
		await init();
		expect(calls.order).toEqual(['migrations', 'register']);

		calls.order = [];
		await calls.steps!.closeDatabase();
		expect(calls.order).toEqual(['forget', 'forgotten', 'close the pools']);
	}
);
