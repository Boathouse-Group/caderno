import { defineConfig, devices } from '@playwright/test';

/**
 * The clean-install test (`pnpm test:selfhost`): copies the repository to a temporary
 * directory, runs the documented `docker compose up -d`, and drives the setup wizard to a
 * signed-in admin. Slow (it builds the image), so it is not part of `pnpm test`.
 * See wiki/operations/testing.md.
 */
export default defineConfig({
	testDir: 'tests/selfhost',
	testMatch: '**/*.selfhost.ts',
	// The first step builds the image.
	timeout: 20 * 60_000,
	expect: { timeout: 30_000 },
	workers: 1,
	retries: 0,
	reporter: [['list']],
	outputDir: 'test-results/selfhost',
	// The test names its addresses itself: the wizard moves the app to another one.
	use: {
		...devices['Desktop Chrome'],
		locale: 'en-GB',
		trace: 'retain-on-failure'
	}
});
