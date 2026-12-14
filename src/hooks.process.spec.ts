import { eq } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';
import { folderSharedWith } from '../tests/helpers/sharing';
import { createUser } from '../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { folder, share } from '#lib/server/db/schema.ts';
import type { ShutdownSteps } from '#lib/server/shutdown.ts';

const calls = vi.hoisted(() => ({
	order: [] as string[],
	steps: null as ShutdownSteps | null,
	hang: false
}));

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
		if (calls.hang) return new Promise(() => {});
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

it(
	'gives a share the new name of its folder that a stopped process left',
	{ timeout: 30_000 },
	async () => {
		const rui = await createUser('Rui');
		const { ownerId, shareId } = await folderSharedWith(rui, 'Obra');
		await db.update(folder).set({ path: 'Quinta' }).where(eq(folder.ownerId, ownerId));
		await db.update(share).set({ renamePending: true }).where(eq(share.id, shareId));
		const { init } = await import('./hooks.server');
		await init();
		const [row] = await db.select().from(share).where(eq(share.id, shareId));
		expect(row).toMatchObject({ mountName: 'Quinta', renamePending: false });
	}
);

it('closes the pools when deleting the row does not end', { timeout: 30_000 }, async () => {
	const { init } = await import('./hooks.server');
	await init();
	calls.order = [];
	calls.hang = true;
	try {
		await calls.steps!.closeDatabase();
	} finally {
		calls.hang = false;
	}
	expect(calls.order).toEqual(['forget', 'close the pools']);
});
