import { expect, test, type Page } from './helpers/test';
import { axeFindings, describeFindings } from './helpers/axe';
import { CallbackServer } from './helpers/callback-server';
import { sql } from './helpers/database';
import { signUp } from './helpers/flows';
import { existingEmailIds, firstLink, signInCode, waitForEmail } from './helpers/mailpit';
import {
	BrowserOAuthProvider,
	connect,
	finishAuthorization,
	startAuthorization,
	textOf
} from './helpers/mcp-client';

/**
 * Sign-in by the code of the sign-in email, read from MailPit: a new address and an existing
 * account, the link of the same email, wrong, spent and expired codes, a new code, the page
 * without scripts and the return to an assistant's authorization.
 */

const callbacks = new CallbackServer(31691);
test.beforeAll(() => callbacks.start());
test.afterAll(() => callbacks.stop());

const stamp = Date.now();

/** What the page says for a wrong, expired, used or missing code: the same for all. */
const INVALID_OR_EXPIRED =
	'That code is not right or no longer valid. Check the email or ask for a new one.';

/** Asks for the sign-in email on the page that is open, and returns the email's text. */
async function requestCode(page: Page, email: string): Promise<string> {
	await page.locator('input[name="email"]').fill(email);
	const before = await existingEmailIds(email);
	await page.locator('form:has(input[name="email"]) button[type="submit"]').click();
	await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
	return (await waitForEmail(email, 30_000, before)).text;
}

async function typeCode(page: Page, code: string): Promise<void> {
	await page.getByLabel('Code from the email').fill(code);
	await page.getByTestId('sign-in-code-submit').click();
}

function otherCode(code: string): string {
	return code === '000000' ? '111111' : '000000';
}

test('a new address signs up with the code from the email', async ({ page }) => {
	const email = `e2e-code-new-${stamp}@example.test`;
	await page.goto('/login', { waitUntil: 'networkidle' });
	const text = await requestCode(page, email);
	const code = page.getByLabel('Code from the email');
	await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
	await expect(code).toHaveAttribute('inputmode', 'numeric');
	await expect(page.getByRole('status')).toContainText(`We sent a code to ${email}.`);
	const found = await axeFindings(page, '/login (code)');
	expect(found, describeFindings(found)).toEqual([]);

	await typeCode(page, signInCode(text));
	await expect(page).toHaveURL(/\/notes/);
	expect(await sql('select 1 from "user" where email = $1', [email])).toHaveLength(1);
});

test('an existing account signs in with the code or with the link, and one email signs in once', async ({
	browser
}) => {
	const email = `e2e-code-existing-${stamp}@example.test`;
	const page = await (await browser.newContext()).newPage();
	await signUp(page, email);

	await test.step('the link in the same email still works', async () => {
		await page.context().clearCookies();
		await page.goto('/login', { waitUntil: 'networkidle' });
		const text = await requestCode(page, email);
		await page.goto(firstLink(text, '/magic-link/verify'));
		await expect(page).toHaveURL(/\/notes/);
	});

	await test.step('the code signs in on another device, and its link stops working', async () => {
		const phone = await (await browser.newContext()).newPage();
		await phone.goto('/login', { waitUntil: 'networkidle' });
		const text = await requestCode(phone, email);
		await typeCode(phone, signInCode(text));
		await expect(phone).toHaveURL(/\/notes/);

		const other = await (await browser.newContext()).newPage();
		await other.goto(firstLink(text, '/magic-link/verify'));
		await expect(other).toHaveURL(/\/login/);
	});
});

test('a wrong code, too many tries, an expired code and a new code', async ({ page }) => {
	const email = `e2e-code-tries-${stamp}@example.test`;
	await page.goto('/login', { waitUntil: 'networkidle' });
	const first = signInCode(await requestCode(page, email));
	const error = page.getByTestId('code-error');

	await test.step('a wrong code says so, and the field is empty again', async () => {
		await typeCode(page, otherCode(first));
		await expect(error).toHaveText(INVALID_OR_EXPIRED);
		await expect(page.getByLabel('Code from the email')).toHaveValue('');
		const found = await axeFindings(page, '/login (wrong code)');
		expect(found, describeFindings(found)).toEqual([]);
	});

	await test.step('the third wrong try asks for a new code, and the right one no longer works', async () => {
		await typeCode(page, otherCode(first));
		await expect(error).toHaveText(INVALID_OR_EXPIRED);
		await typeCode(page, otherCode(first));
		await expect(error).toHaveText('Too many wrong tries for this code. Ask for a new one.');
		await typeCode(page, first);
		await expect(error).toContainText('Ask for a new one.');
		await expect(page).toHaveURL(/\/login/);
	});

	await test.step('a new code arrives, and the screen says the one before no longer works', async () => {
		const before = await existingEmailIds(email);
		await page.getByTestId('sign-in-code-new').click();
		await expect(page.getByRole('status')).toContainText(
			`We sent a new code to ${email}. The one before no longer works.`
		);
		await expect(error).toHaveCount(0);
		const second = signInCode((await waitForEmail(email, 30_000, before)).text);

		// Ten minutes later it has expired.
		await sql(
			`update verification set expires_at = now() - interval '1 minute' where identifier = $1`,
			[`sign-in-otp-${email}`]
		);
		await typeCode(page, second);
		await expect(error).toHaveText(INVALID_OR_EXPIRED);
	});

	await test.step('the next new code signs in', async () => {
		const before = await existingEmailIds(email);
		await page.getByTestId('sign-in-code-new').click();
		await expect(error).toHaveCount(0);
		const third = signInCode((await waitForEmail(email, 30_000, before)).text);
		await typeCode(page, third);
		await expect(page).toHaveURL(/\/notes/);
	});
});

test('"Use another email" goes back to the email field', async ({ page }) => {
	await page.goto('/login', { waitUntil: 'networkidle' });
	await requestCode(page, `e2e-code-back-${stamp}@example.test`);
	await page.getByRole('button', { name: 'Use another email' }).click();
	await expect(page.locator('input[name="email"]')).toBeVisible();
	await expect(page.getByLabel('Code from the email')).toHaveCount(0);
});

test('the code works without JavaScript', async ({ browser }) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	const page = await context.newPage();
	const email = `e2e-code-nojs-${stamp}@example.test`;
	await page.goto('/login');
	const text = await requestCode(page, email);
	await typeCode(page, otherCode(signInCode(text)));
	await expect(page.getByTestId('code-error')).toHaveText(INVALID_OR_EXPIRED);

	await test.step('a new code, then "Use another email", both by form posts', async () => {
		const before = await existingEmailIds(email);
		await page.getByTestId('sign-in-code-new').click();
		await expect(page.getByRole('status')).toContainText('We sent a new code');
		const code = signInCode((await waitForEmail(email, 30_000, before)).text);
		await typeCode(page, code);
		await expect(page).toHaveURL(/\/notes/);
	});

	await test.step('"Use another email" opens the email field again', async () => {
		await context.clearCookies();
		await page.goto('/login');
		await requestCode(page, `e2e-code-nojs-back-${stamp}@example.test`);
		await page.getByRole('button', { name: 'Use another email' }).click();
		await expect(page).toHaveURL(/\/login\??$/);
		await expect(page.locator('input[name="email"]')).toBeVisible();
	});
	await context.close();
});

test('without JavaScript, a new code refused by the limit keeps the code field, and the code sent before works', async ({
	browser
}) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	const page = await context.newPage();
	const email = `e2e-code-nojs-limit-${stamp}@example.test`;
	await page.goto('/login');
	const first = signInCode(await requestCode(page, email));
	// The address has used up its places in the window of the limit on sign-in emails.
	await sql(`update rate_limit set count = 5 where key = $1`, [`signin_email:${email}`]);

	await page.getByTestId('sign-in-code-new').click();
	await expect(page.getByTestId('rate-limited')).toBeVisible();
	await expect(page.getByLabel('Code from the email')).toBeVisible();
	await typeCode(page, first);
	await expect(page).toHaveURL(/\/notes/);
	await context.close();
});

test('signing in with the code resumes an assistant authorization', async ({
	browser,
	baseURL
}) => {
	const serverUrl = new URL('/mcp', baseURL);
	const email = `e2e-code-oauth-${stamp}@example.test`;
	const page = await (await browser.newContext()).newPage();
	const assistant = new BrowserOAuthProvider(callbacks.url, 'E2E code assistant');
	const url = await startAuthorization(serverUrl, assistant);

	await page.goto(url.href, { waitUntil: 'networkidle' });
	await expect(page).toHaveURL(/\/login\?/);
	await expect(page.getByRole('heading', { level: 1 })).toContainText('E2E code assistant');
	const text = await requestCode(page, email);
	await typeCode(page, signInCode(text));

	await expect(page).toHaveURL(/\/connect\?/);
	await page.waitForLoadState('networkidle');
	await page.locator('input[name="name"]').fill('Code assistant');
	await page.locator('input[name="access"][value="read"]').check({ force: true });
	await page.locator('input[name="folders"][value="all"]').check({ force: true });
	const callback = callbacks.next();
	await page.locator('form[action*="/allow"] button[type="submit"]').click();
	await finishAuthorization(serverUrl, assistant, await callback);

	const client = await connect(serverUrl, assistant);
	expect(textOf(await client.callTool({ name: 'list_notes', arguments: {} }))).toBeTruthy();
	await client.close();
});
