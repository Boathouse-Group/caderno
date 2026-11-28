import { expect, test, type Page } from './helpers/test';
import { CallbackServer } from './helpers/callback-server';
import { signUp } from './helpers/flows';
import {
	BrowserOAuthProvider,
	connect,
	finishAuthorization,
	startAuthorization,
	textOf
} from './helpers/mcp-client';

/**
 * Passkeys with Chrome's virtual WebAuthn authenticator: added in the settings with a name,
 * used to sign in (also in the middle of connecting an assistant), and removed.
 */

const callbacks = new CallbackServer(31687);
test.beforeAll(() => callbacks.start());
test.afterAll(() => callbacks.stop());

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

async function signOut(page: Page): Promise<void> {
	await page.context().clearCookies();
	await page.goto('/login', { waitUntil: 'networkidle' });
}

test('add a passkey, sign in with it, connect an assistant, remove it', async ({
	page,
	baseURL
}) => {
	const email = `e2e-passkey-${Date.now()}@example.test`;
	await addVirtualAuthenticator(page);
	await signUp(page, email);

	await test.step('add a passkey with a name in the settings', async () => {
		await page.goto('/settings/sign-in', { waitUntil: 'networkidle' });
		await page.getByLabel('Name of the passkey').fill('E2E laptop');
		await page.getByTestId('passkey-add').click();
		await expect(page.getByTestId('passkey-item')).toHaveCount(1);
		await expect(page.getByTestId('passkey-item')).toContainText('E2E laptop');
	});

	await test.step('sign in with the passkey', async () => {
		await signOut(page);
		await page.getByTestId('passkey-sign-in').click();
		await expect(page).toHaveURL(/\/notes/);
	});

	await test.step('sign in with the passkey in the middle of connecting an assistant', async () => {
		await signOut(page);
		const serverUrl = new URL('/mcp', baseURL);
		const assistant = new BrowserOAuthProvider(callbacks.url, 'E2E passkey assistant');
		const url = await startAuthorization(serverUrl, assistant);
		await page.goto(url.href, { waitUntil: 'networkidle' });
		await expect(page).toHaveURL(/\/login\?/);
		await page.getByTestId('passkey-sign-in').click();
		await expect(page).toHaveURL(/\/connect\?/);
		// The choices only stick once the page has hydrated.
		await page.waitForLoadState('networkidle');
		await page.locator('input[name="name"]').fill('Passkey assistant');
		await page.locator('input[name="access"][value="read"]').check({ force: true });
		await page.locator('input[name="folders"][value="all"]').check({ force: true });
		const callback = callbacks.next();
		await page.locator('form[action*="/allow"] button[type="submit"]').click();
		await finishAuthorization(serverUrl, assistant, await callback);
		const client = await connect(serverUrl, assistant);
		expect(textOf(await client.callTool({ name: 'list_notes', arguments: {} }))).toBeTruthy();
		await client.close();
	});

	await test.step('remove the passkey: it no longer signs in', async () => {
		await page.goto('/settings/sign-in', { waitUntil: 'networkidle' });
		await page.getByRole('button', { name: 'Remove E2E laptop' }).click();
		await expect(page.getByTestId('passkey-item')).toHaveCount(0);
		await signOut(page);
		await page.getByTestId('passkey-sign-in').click();
		await expect(page.getByTestId('passkey-error')).toBeVisible();
		await expect(page).toHaveURL(/\/login/);
	});
});
