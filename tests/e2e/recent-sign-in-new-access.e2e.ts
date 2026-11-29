import { expect, test, type Locator, type Page } from './helpers/test';
import { sql } from './helpers/database';
import { signUp } from './helpers/flows';
import { existingEmailIds, signInCode, waitForEmail } from './helpers/mailpit';

/**
 * New access needs a recent sign-in: a new passkey, a new API token and a new manual OAuth
 * client. With an older sign-in the window opens, the person confirms it is them, and what
 * they typed goes on.
 */

/** Makes every session of the account an hour old: open, but not a recent sign-in. */
async function ageSessions(email: string): Promise<void> {
	await sql(
		`update session set created_at = now() - interval '1 hour'
		where user_id = (select id from "user" where email = $1)`,
		[email]
	);
}

/** A platform authenticator that holds discoverable credentials and always verifies the user. */
async function addVirtualAuthenticator(page: Page): Promise<void> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: {
			protocol: 'ctap2',
			transport: 'internal',
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true,
			automaticPresenceSimulation: true
		}
	});
}

/** Confirms the sign-in with a code by email in the window. */
async function confirmWithCode(dialog: Locator, email: string): Promise<void> {
	await expect(dialog).toBeVisible();
	const sentBefore = await existingEmailIds(email);
	await dialog.getByTestId('recent-sign-in-send').click();
	await expect(dialog.getByTestId('recent-sign-in-sent')).toContainText(email);
	const mail = await waitForEmail(email, 30_000, sentBefore);
	await dialog.locator('input[name="code"]').fill(signInCode(mail.text));
	await dialog.getByTestId('recent-sign-in-confirm').click();
	await expect(dialog).toBeHidden();
}

test('a new passkey, token and client each wait for a recent sign-in', async ({ page }) => {
	const email = `e2e-new-access-${Date.now()}@example.test`;
	await addVirtualAuthenticator(page);
	await signUp(page, email);

	await test.step('a passkey after an old sign-in: the window, a code, then it is added', async () => {
		await ageSessions(email);
		await page.goto('/settings/sign-in', { waitUntil: 'networkidle' });
		await page.getByLabel('Name of the passkey').fill('After the code');
		await page.getByTestId('passkey-add').click();
		const dialog = page.getByTestId('recent-sign-in-dialog');
		// No passkey on the account yet: the window offers only the code.
		await expect(dialog.getByTestId('recent-sign-in-passkey')).toHaveCount(0);
		await confirmWithCode(dialog, email);
		await expect(page.getByTestId('passkey-item')).toHaveCount(1);
		await expect(page.getByTestId('passkey-item')).toContainText('After the code');
	});

	await test.step('the server refuses the registration route to an old session', async () => {
		await ageSessions(email);
		const answer = await page.request.get('/api/auth/passkey/generate-register-options');
		expect(answer.status()).toBe(403);
		expect(await answer.json()).toMatchObject({ code: 'RECENT_SIGN_IN_REQUIRED' });
	});

	await test.step('a token after an old sign-in: the window, the passkey, then it is created', async () => {
		await ageSessions(email);
		await page.goto('/settings/connections', { waitUntil: 'networkidle' });
		const form = page.locator('form[action="?/createToken"]');
		await form.locator('input[name="name"]').fill('After the passkey');
		await form.locator('input[name="access"][value="read"]').check({ force: true });
		await form.locator('input[name="folders"][value="all"]').check({ force: true });
		await form.locator('button[type="submit"]').click();
		const dialog = page.getByTestId('recent-sign-in-dialog');
		await expect(dialog).toBeVisible();
		await dialog.getByTestId('recent-sign-in-passkey').click();
		await expect(dialog).toBeHidden();
		await expect(page.getByRole('textbox', { name: 'Your token' })).toBeVisible();
	});

	await test.step('a manual client after an old sign-in: the window, a code, then it is created', async () => {
		await ageSessions(email);
		await page.goto('/settings/connections', { waitUntil: 'networkidle' });
		const form = page.locator('form[action="?/createClient"]');
		await form.locator('input[name="name"]').fill('After the code');
		await form.getByTestId('redirect-preset-gemini-enterprise').click();
		await form.locator('button[type="submit"]').click();
		await confirmWithCode(page.getByTestId('recent-sign-in-dialog'), email);
		await expect(page.getByTestId('client-sheet')).toBeVisible();
	});
});

test('without JavaScript a new token shows the code on the page, then is made again', async ({
	page,
	browser
}) => {
	const email = `e2e-new-access-nojs-${Date.now()}@example.test`;
	await signUp(page, email);
	await ageSessions(email);

	const context = await browser.newContext({
		javaScriptEnabled: false,
		storageState: await page.context().storageState()
	});
	const plain = await context.newPage();
	await plain.goto('/settings/connections');
	const create = async () => {
		const form = plain.locator('form[action="?/createToken"]');
		await form.locator('input[name="name"]').fill('No script');
		await form.locator('input[name="access"][value="read"]').check({ force: true });
		await form.locator('input[name="folders"][value="all"]').check({ force: true });
		await form.locator('button[type="submit"]').click();
	};
	await create();

	const steps = plain.getByTestId('recent-sign-in-card');
	await expect(steps).toBeVisible();
	const sentBefore = await existingEmailIds(email);
	await steps.getByTestId('recent-sign-in-send').click();
	const mail = await waitForEmail(email, 30_000, sentBefore);
	await plain
		.getByTestId('recent-sign-in-card')
		.locator('input[name="code"]')
		.fill(signInCode(mail.text));
	await plain.getByTestId('recent-sign-in-confirm').click();
	await expect(plain.getByTestId('recent-sign-in-confirmed')).toBeVisible();

	await create();
	await expect(plain.getByRole('textbox', { name: 'Your token' })).toBeVisible();
	await context.close();
});
