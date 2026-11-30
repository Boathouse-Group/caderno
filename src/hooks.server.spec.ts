import { expect, it, vi } from 'vitest';

const ran = vi.hoisted(() => ({ migrations: false }));

// Half a Stripe configuration: the key without the webhook secret.
vi.mock('$app/env/private', async (importOriginal) => ({
	...(await importOriginal<Record<string, unknown>>()),
	STRIPE_SECRET_KEY: 'sk_test_halfSet',
	STRIPE_WEBHOOK_SECRET: undefined
}));
vi.mock('#lib/server/db/index.ts', async (importOriginal) => ({
	...(await importOriginal<Record<string, unknown>>()),
	runMigrations: () => {
		ran.migrations = true;
		return Promise.reject(new Error('the migrations ran'));
	}
}));

it('refuses a half-set Stripe configuration before it applies the migrations', async () => {
	const { init } = await import('./hooks.server');
	await expect(init()).rejects.toThrow('STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET go together');
	expect(ran.migrations).toBe(false);
});
