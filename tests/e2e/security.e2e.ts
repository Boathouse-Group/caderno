import { expect, test } from './helpers/test';
import { axeFindings, describeFindings } from './helpers/axe';
import { sql } from './helpers/database';
import { createTokenInUi, signUp } from './helpers/flows';
import { existingEmailIds, firstLink, waitForEmail } from './helpers/mailpit';
import { connectWithToken } from './helpers/mcp-client';

/**
 * Protections a person can see: security headers, request limits with their plain message,
 * images in notes that never load, and the recent sign-in the instance settings ask for.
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

test('changing the instance settings needs a recent sign-in', async ({ page, baseURL }) => {
	const [instance] = await sql<{ admin_user_id: string | null }>(
		'select admin_user_id from instance where id = 1'
	);
	test.skip(Boolean(instance?.admin_user_id), 'this install already has an admin');
	const email = `e2e-admin-${Date.now()}@example.test`;
	await signUp(page, email);
	const [me] = await sql<{ id: string }>('select id from "user" where email = $1', [email]);
	await sql('update instance set admin_user_id = $1 where id = 1', [me.id]);
	const origin = new URL(baseURL!).origin;
	try {
		// A session from an hour ago: open, but not recent enough for these settings.
		await sql(`update session set created_at = now() - interval '1 hour' where user_id = $1`, [
			me.id
		]);
		await page.goto('/settings/instance', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('sign-in-again-card')).toBeVisible();
		const found = await axeFindings(page, '/settings/instance (sign in again)');
		expect(found, describeFindings(found)).toEqual([]);
		const stale = await page.request.post('/settings/instance?/settings', {
			form: { origin },
			headers: { origin }
		});
		expect(stale.status()).toBe(403);

		const before = await existingEmailIds(email);
		await page.getByTestId('sign-in-again').click();
		await expect(page.getByTestId('sign-in-again-sent')).toBeVisible();
		const mail = await waitForEmail(email, 30_000, before);
		await page.goto(firstLink(mail.text, '/magic-link/verify'));
		await expect(page).toHaveURL(/\/settings\/instance/);
		await expect(page.getByTestId('sign-in-again-card')).toHaveCount(0);
		// Past the check: the form itself is looked at now (and is incomplete).
		const fresh = await page.request.post('/settings/instance?/settings', {
			form: { origin },
			headers: { origin }
		});
		expect(fresh.status()).not.toBe(403);
	} finally {
		await sql('update instance set admin_user_id = null where id = 1');
	}
});
