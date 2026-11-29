/**
 * The test OpenID Connect provider (oidc-provider.ts) and the second app that signs in with
 * it. Development and CI values, not secrets. Shared by playwright.config.ts and the tests.
 */
export const testProvider = {
	port: 5197,
	issuer: 'http://127.0.0.1:5197',
	clientId: 'e2e-client',
	clientSecret: 'e2e-client-secret',
	name: 'Test provider',
	/** The app configured with the provider and with invite-only sign-ups. */
	appPort: 5191,
	/** With invite-only sign-ups, addresses at this domain may create an account. */
	allowedDomain: 'allowed.test'
};

/** The fake PostHog (fake-posthog.ts) the second app sends to, with a test project key. */
export const fakePostHog = {
	port: 5198,
	host: 'http://127.0.0.1:5198',
	key: 'phc_e2e_test_project'
};
