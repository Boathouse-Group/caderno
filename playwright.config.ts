import { defineConfig, devices } from '@playwright/test';
import { loadEnv } from 'vite';
import { e2eDatabaseUrl } from './tests/e2e/helpers/database';
import { fakePostHog, testProvider } from './tests/e2e/helpers/test-provider';

/** The environment the apps read (`.env` under the process environment). */
const env = loadEnv('development', process.cwd(), '');

// The apps send to the development MailPit, and the tests read it (tests/e2e/helpers/mailpit.ts).
if (env.MAILPIT_URL) process.env.MAILPIT_URL ??= env.MAILPIT_URL;

/**
 * The main app under test, the hosted service with open sign-ups, on a port of its own and on
 * the end-to-end database, so a run never reaches the dev server nor its data.
 */
const appPort = 5192;
const baseURL = `http://localhost:${appPort}`;
const databaseURL = e2eDatabaseUrl();

/**
 * A second app for sign-in with a provider: configured with the test OpenID Connect provider,
 * with invite-only sign-ups and with the team checkout off, which the main app (the hosted
 * service, open sign-ups, the team plan on sale) cannot be. It shares the database and MailPit with the main app.
 */
const providersURL = `http://localhost:${testProvider.appPort}`;

/**
 * The tests of the second app: sign-in with a provider, the team plan with its checkout off, and
 * PostHog, which only the second app has, sending to a fake PostHog (fake-posthog.ts).
 */
const analyticsTests = '**/analytics-on.e2e.ts';
const providerTests = [
	'**/sign-in-provider.e2e.ts',
	'**/team-checkout-off.e2e.ts',
	'**/comparison-without-prices.e2e.ts',
	analyticsTests
];

/** The signed-in accessibility audit, which needs the people its setup project makes. */
const signedInAudit = '**/accessibility-signed-in.e2e.ts';

/**
 * Both apps share the database, so the rate limits too, and every test signs in from the same
 * address: the suite asks for more sign-in emails per address of the client than a person ever
 * would. Only that limit is raised; the one per email address stays (security.e2e.ts).
 */
const e2eRateLimits = JSON.stringify({ signin_ip: { max: 2000, window: 15 * 60 } });

/**
 * Simulated payments for both apps, whatever Stripe keys the developer's `.env` holds: empty
 * values win over the file, so a local run never reaches the Stripe sandbox.
 */
const noStripe = { STRIPE_SECRET_KEY: '', STRIPE_WEBHOOK_SECRET: '' };

export default defineConfig({
	testDir: 'tests/e2e',
	testMatch: '**/*.e2e.ts',
	outputDir: 'test-results/e2e',
	timeout: 120_000,
	// Locally one worker, on a machine that also runs the dev server; CI keeps Playwright's default.
	workers: process.env.CI ? undefined : 1,
	expect: { timeout: 15_000 },
	reporter: [['list']],
	use: {
		...devices['Desktop Chrome'],
		locale: 'en-GB',
		// Without smooth scrolling: a forced action clicks where its target was measured, and a
		// page still scrolling (after a fill, for one) would move the target from under it.
		reducedMotion: 'reduce',
		trace: 'retain-on-failure'
	},
	projects: [
		{ name: 'app', testIgnore: [...providerTests, signedInAudit], use: { baseURL } },
		// The signed-in accessibility audit: the setup makes its people once, then its tests run
		// side by side, each with their saved sessions.
		{
			name: 'accessibility-people',
			testMatch: '**/accessibility.setup.ts',
			use: { baseURL }
		},
		{
			name: 'accessibility',
			testMatch: signedInAudit,
			dependencies: ['accessibility-people'],
			use: { baseURL }
		},
		{
			name: 'providers',
			testMatch: providerTests.filter((pattern) => pattern !== analyticsTests),
			use: { baseURL: providersURL }
		},
		// The fake PostHog counts every event of the second app, so the PostHog tests run after
		// the other tests of that app, which also send events (refused sign-ups).
		{
			name: 'analytics',
			testMatch: analyticsTests,
			dependencies: ['providers'],
			use: { baseURL: providersURL }
		}
	],
	// Locally both apps run `vite dev` beside the dev server, each with its own dependency cache
	// (VITE_CACHE_DIR), so they never rewrite the dev server's. CI tests the production build,
	// made in an earlier step, which also avoids dev-only page reloads while Vite discovers
	// dependencies. Neither app is ever reused: each run starts them on a database emptied first.
	webServer: [
		{
			command: `node tests/e2e/helpers/reset-database.ts && ${
				process.env.CI ? `PORT=${appPort} node build` : `pnpm exec vite dev --port ${appPort}`
			}`,
			url: baseURL,
			reuseExistingServer: false,
			timeout: 300_000,
			env: {
				DATABASE_URL: databaseURL,
				ORIGIN: baseURL,
				RATE_LIMITS: e2eRateLimits,
				PLANS_CONFIG: 'config/plans.e2e.json',
				// The placeholder amounts, whatever pricing file the developer's environment names.
				PRICING_CONFIG: 'config/pricing.example.json',
				...noStripe,
				VITE_CACHE_DIR: 'node_modules/.vite-e2e'
			}
		},
		{
			command: 'node tests/e2e/helpers/oidc-provider.ts',
			url: `${testProvider.issuer}/.well-known/openid-configuration`,
			reuseExistingServer: !process.env.CI,
			env: {
				OIDC_TEST_PORT: String(testProvider.port),
				OIDC_TEST_CLIENT_ID: testProvider.clientId,
				OIDC_TEST_CLIENT_SECRET: testProvider.clientSecret
			}
		},
		{
			command: 'node tests/e2e/helpers/fake-posthog.ts',
			url: `${fakePostHog.host}/__health`,
			reuseExistingServer: !process.env.CI,
			env: { FAKE_POSTHOG_PORT: String(fakePostHog.port) }
		},
		{
			command: process.env.CI
				? `PORT=${testProvider.appPort} node build`
				: `pnpm exec vite dev --port ${testProvider.appPort}`,
			url: providersURL,
			reuseExistingServer: false,
			timeout: 300_000,
			env: {
				DATABASE_URL: databaseURL,
				ORIGIN: providersURL,
				OIDC_ISSUER: testProvider.issuer,
				OIDC_CLIENT_ID: testProvider.clientId,
				OIDC_CLIENT_SECRET: testProvider.clientSecret,
				OIDC_NAME: testProvider.name,
				SIGNUPS: 'invite-only',
				SIGNUP_ALLOW: `@${testProvider.allowedDomain}`,
				RATE_LIMITS: e2eRateLimits,
				// The hosted service before it opens: the team plan cannot be bought, so no trial either.
				PLANS_CONFIG: 'config/plans.e2e-providers.json',
				// No pricing file: the comparison shows no prices section.
				PRICING_CONFIG: '',
				...noStripe,
				// The main app sends the timed emails.
				EMAIL_SCHEDULER: 'off',
				// PostHog on, to the fake one; the main app has no key, so it loads no PostHog code.
				PUBLIC_POSTHOG_KEY: fakePostHog.key,
				PUBLIC_POSTHOG_HOST: fakePostHog.host,
				VITE_CACHE_DIR: 'node_modules/.vite-providers'
			}
		}
	]
});
