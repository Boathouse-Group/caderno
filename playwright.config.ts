import { defineConfig, devices } from '@playwright/test';
import { loadEnv } from 'vite';
import { fakePostHog, testProvider } from './tests/e2e/helpers/test-provider';

/** The environment the dev server reads (`.env` under the process environment). */
const env = loadEnv('development', process.cwd(), '');

const baseURL = process.env.E2E_BASE_URL ?? env.ORIGIN ?? 'http://localhost:5190';

/**
 * A dev server on HTTPS with its own certificate (DEV_HTTPS_CERT): the browser accepts it the
 * way a person accepts the warning, and Node clients in the tests (MCP, fetch) trust it.
 */
const devHttps = baseURL.startsWith('https:') && !process.env.CI;
if (devHttps && env.DEV_HTTPS_CERT) process.env.NODE_EXTRA_CA_CERTS ??= env.DEV_HTTPS_CERT;

// The tests read the dev server's MailPit (tests/e2e/helpers/mailpit.ts).
if (env.MAILPIT_URL) process.env.MAILPIT_URL ??= env.MAILPIT_URL;

/**
 * A second app for sign-in with a provider: configured with the test OpenID Connect provider,
 * with invite-only sign-ups and with the team checkout off, which the main app (the hosted
 * service, open sign-ups, the team plan on sale) cannot be. It shares the database and MailPit with the main app.
 */
const providersURL = process.env.E2E_PROVIDERS_URL ?? `http://localhost:${testProvider.appPort}`;

/**
 * The tests of the second app: sign-in with a provider, the team plan with its checkout off, and
 * PostHog, which only the second app has, sending to a fake PostHog (fake-posthog.ts).
 */
const analyticsTests = '**/analytics-on.e2e.ts';
const providerTests = ['**/sign-in-provider.e2e.ts', '**/team-checkout-off.e2e.ts', analyticsTests];

/**
 * Both apps share the database, so the rate limits too, and every test signs in from the same
 * address: the suite asks for more sign-in emails per address of the client than a person ever
 * would. Only that limit is raised; the one per email address stays (security.e2e.ts).
 */
const e2eRateLimits = JSON.stringify({ signin_ip: { max: 2000, window: 15 * 60 } });

export default defineConfig({
	testDir: 'tests/e2e',
	testMatch: '**/*.e2e.ts',
	globalSetup: './tests/e2e/helpers/global-setup.ts',
	// Each run deletes this folder before its global setup, so the copy of the saved sign-ups
	// (`saved-signups.ts`) sits beside it, in `test-results`.
	outputDir: 'test-results/e2e',
	timeout: 120_000,
	// Locally one worker, on a machine that also runs the dev servers; CI keeps Playwright's default.
	workers: process.env.CI ? undefined : 1,
	expect: { timeout: 15_000 },
	reporter: [['list']],
	use: {
		...devices['Desktop Chrome'],
		locale: 'en-GB',
		// Without smooth scrolling: a forced action clicks where its target was measured, and a
		// page still scrolling (after a fill, for one) would move the target from under it.
		reducedMotion: 'reduce',
		trace: 'retain-on-failure',
		...(devHttps ? { ignoreHTTPSErrors: true } : {})
	},
	projects: [
		{ name: 'app', testIgnore: providerTests, use: { baseURL } },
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
	// Locally the tests reuse the running dev servers. CI tests the production build, made in
	// an earlier step, which also avoids dev-only page reloads while Vite discovers dependencies.
	webServer: [
		{
			command: process.env.CI ? 'PORT=5190 node build' : 'pnpm dev',
			url: baseURL,
			ignoreHTTPSErrors: devHttps,
			reuseExistingServer: !process.env.CI,
			timeout: 300_000,
			env: { RATE_LIMITS: e2eRateLimits }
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
			ignoreHTTPSErrors: providersURL.startsWith('https:') && !process.env.CI,
			reuseExistingServer: !process.env.CI,
			timeout: 300_000,
			env: {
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
				// The main app sends the timed emails.
				EMAIL_SCHEDULER: 'off',
				// PostHog on, to the fake one; the main app has no key, so it loads no PostHog code.
				PUBLIC_POSTHOG_KEY: fakePostHog.key,
				PUBLIC_POSTHOG_HOST: fakePostHog.host,
				// Its own dependency cache, so it never rewrites the running dev server's.
				VITE_CACHE_DIR: 'node_modules/.vite-providers'
			}
		}
	]
});
