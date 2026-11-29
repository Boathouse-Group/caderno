import { expect, test } from './helpers/test';
import { signUp } from './helpers/flows';

/**
 * Without PUBLIC_POSTHOG_KEY (the main app of the tests, as any install without one): the
 * browser loads no PostHog code and sends no request for it, and `/eventos` does not exist
 * (decision 0097). analytics-on.e2e.ts proves the opposite on the app that has a key.
 */
test('without a key the browser loads no PostHog code and sends nothing', async ({
	page,
	baseURL,
	request
}) => {
	const origin = new URL(baseURL!).origin;
	const requested: string[] = [];
	const posthogScripts: string[] = [];
	page.on('request', (r) => requested.push(r.url()));
	page.on('response', async (response) => {
		if (response.request().resourceType() !== 'script') return;
		const code = await response.text().catch(() => '');
		if (code.includes('__PosthogExtensions__') || code.includes('posthog-js')) {
			posthogScripts.push(response.url());
		}
	});

	await page.goto('/', { waitUntil: 'networkidle' });
	await page.goto('/precos', { waitUntil: 'networkidle' });
	await signUp(page, `e2e-noposthog-${Date.now()}@example.test`);
	await page.waitForLoadState('networkidle');
	await page.goto('/settings', { waitUntil: 'networkidle' });

	expect(posthogScripts).toEqual([]);
	expect(requested.filter((url) => url.includes('/eventos'))).toEqual([]);
	// Only the few lines that would load it (src/lib/posthog/index.ts) are in the app's code.
	expect(
		requested.filter((url) => /posthog-js|posthog-recorder|lib\/posthog\/browser/.test(url))
	).toEqual([]);
	expect(requested.filter((url) => new URL(url).origin !== origin)).toEqual([]);
	expect((await request.post('/eventos/e/', { data: '{}' })).status()).toBe(404);
});
