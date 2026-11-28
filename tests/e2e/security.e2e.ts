import { expect, test } from './helpers/test';
import { axeFindings, describeFindings } from './helpers/axe';
import { createTokenInUi, signUp } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';

/**
 * Protections a person can see: security headers, request limits with their plain message and
 * images in notes that never load. The Admin tab's recent sign-in is in admin.e2e.ts.
 */

test('every response carries the security headers, and pages a strict policy', async ({
	request,
	baseURL
}) => {
	// HSTS only over https (CI runs over http, a dev server for a review over https).
	const hsts = baseURL!.startsWith('https:') ? 'max-age=31536000; includeSubDomains' : undefined;
	for (const path of ['/', '/login', '/healthz', '/.well-known/oauth-authorization-server']) {
		const res = await request.get(path);
		const headers = res.headers();
		expect(headers['x-frame-options'], path).toBe('DENY');
		expect(headers['referrer-policy'], path).toBe('strict-origin-when-cross-origin');
		expect(headers['x-content-type-options'], path).toBe('nosniff');
		expect(headers['strict-transport-security'], path).toBe(hsts);
	}
	const csp = (await request.get('/login')).headers()['content-security-policy'];
	expect(csp).toContain("frame-ancestors 'none'");
	expect(csp).toContain("img-src 'self' data:");
	expect(csp).toContain("connect-src 'self';");
	expect(csp).toMatch(/script-src 'self' 'nonce-[^']+'/);
	expect(csp).not.toContain('unsafe-eval');
});

test('without a Sentry DSN, pages load no Sentry code and the report address does not exist', async ({
	page,
	request
}) => {
	const loading: Promise<string>[] = [];
	page.on('response', (response) => {
		if (response.request().resourceType() === 'script') loading.push(response.text());
	});
	await page.goto('/login', { waitUntil: 'networkidle' });
	const scripts = await Promise.all(loading);
	expect(scripts.length).toBeGreaterThan(0);
	expect(scripts.filter((body) => body.includes('sentry.javascript.'))).toEqual([]);
	// The Vite plugin's debug-ID snippet is Sentry code in every chunk: no build has it, since the
	// source maps go up by release (vite.config.ts).
	expect(scripts.filter((body) => body.includes('_sentryDebugIds'))).toEqual([]);
	expect(await page.locator('meta[name="sentry-release"], meta[name="sentry-trace"]').count()).toBe(
		0
	);
	const origin = new URL(page.url()).origin;
	const posted = await request.post('/erros', { data: '{}\n{}', headers: { origin } });
	expect(posted.status()).toBe(404);
	expect((await request.get('/erros')).status()).toBe(404);
});

test('too many sign-in links for one address get a plain message', async ({ page, baseURL }) => {
	const email = `e2e-limit-${Date.now()}@example.test`;
	const origin = new URL(baseURL!).origin;
	for (let i = 0; i < 5; i++) {
		const res = await page.request.post('/login', { form: { email }, headers: { origin } });
		expect(res.status(), `request ${i + 1}`).toBe(200);
	}
	await page.goto('/login', { waitUntil: 'networkidle' });
	await page.locator('input[name="email"]').fill(email);
	await page.locator('form:has(input[name="email"]) button[type="submit"]').click();
	await expect(page.getByTestId('rate-limited')).toHaveText(
		'Too many requests. Try again in a few minutes.'
	);
	const found = await axeFindings(page, '/login (too many requests)');
	expect(found, describeFindings(found)).toEqual([]);
});

test('password attempts on the review sign-in lock the account for a while', async ({ page }) => {
	const email = `e2e-guess-${Date.now()}@example.test`;
	const opened = await page.goto('/login/review', { waitUntil: 'networkidle' });
	test.skip(opened?.status() === 404, 'the review account is off on this install');
	for (let i = 0; i < 5; i++) {
		await page.locator('input[name="email"]').fill(email);
		await page.locator('input[name="password"]').fill(`wrong-${i}`);
		await page.locator('form:has(input[name="password"]) button[type="submit"]').click();
		await expect(page.getByTestId('review-login-error')).toBeVisible();
	}
	await page.locator('input[name="password"]').fill('wrong-again');
	await page.locator('form:has(input[name="password"]) button[type="submit"]').click();
	await expect(page.getByTestId('rate-limited')).toBeVisible();
});

test('an image in a note is a placeholder with its alt text, never loaded', async ({
	page,
	baseURL
}) => {
	await signUp(page, `e2e-images-${Date.now()}@example.test`);
	const token = await createTokenInUi(page, 'Images script');
	const client = await connectWithToken(new URL('/mcp', baseURL), token);
	await client.callTool({
		name: 'write_note',
		arguments: {
			path: 'Fotos.md',
			content: '# Fotos\n\n![Planta da sala](https://tracker.example/pixel.png?who=reader)\n'
		}
	});
	await client.close();
	await page.goto('/notes/Fotos.md', { waitUntil: 'networkidle' });
	const note = page.getByTestId('note-content');
	await expect(note.locator('.image-placeholder')).toHaveText(
		'External image not shown: Planta da sala'
	);
	await expect(note.locator('img')).toHaveCount(0);
});
