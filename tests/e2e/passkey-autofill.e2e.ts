import { expect, test, type Page } from './helpers/test';
import { signUp } from './helpers/flows';
import { addVirtualAuthenticator } from './helpers/virtual-authenticator';

/**
 * Passkeys in the email field's autofill (conditional mediation) on the sign-in page, with
 * Chrome's virtual authenticator. Picking a suggestion happens in the browser's own autofill
 * list, which a test cannot reach, so these tests watch the requests instead: one after
 * hydration, aborted by the email post, the code step and the button, started again when the
 * email field is back, and none without scripts or without support.
 */

const OPTIONS = '/api/auth/passkey/generate-authenticate-options';

/** Records every WebAuthn request of the page, with its mediation and whether it was aborted. */
async function watchWebAuthn(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const calls: { mediation: string; aborted: boolean }[] = [];
		(window as unknown as { webauthnCalls: typeof calls }).webauthnCalls = calls;
		const get = navigator.credentials.get.bind(navigator.credentials);
		navigator.credentials.get = (options?: CredentialRequestOptions) => {
			const call = { mediation: options?.mediation ?? 'optional', aborted: false };
			calls.push(call);
			options?.signal?.addEventListener('abort', () => (call.aborted = true));
			return get(options);
		};
	});
}

async function webauthnCalls(page: Page): Promise<{ mediation: string; aborted: boolean }[]> {
	return page.evaluate(
		() =>
			(window as unknown as { webauthnCalls: { mediation: string; aborted: boolean }[] })
				.webauthnCalls
	);
}

/** Counts the page's requests for passkey options. */
function countOptions(page: Page): () => number {
	let count = 0;
	page.on('request', (request) => {
		if (new URL(request.url()).pathname === OPTIONS) count++;
	});
	return () => count;
}

const conditional = (calls: { mediation: string; aborted: boolean }[]) =>
	calls.filter((c) => c.mediation === 'conditional');

test('the email field offers passkeys once per view, and steps aside for the button', async ({
	page
}) => {
	const email = `e2e-passkey-autofill-${Date.now()}@example.test`;
	const authenticator = await addVirtualAuthenticator(page);
	await signUp(page, email);
	await page.goto('/settings/sign-in', { waitUntil: 'networkidle' });
	await page.getByLabel('Name of the passkey').fill('E2E autofill');
	await page.getByTestId('passkey-add').click();
	await expect(page.getByTestId('passkey-item')).toHaveCount(1);
	await page.context().clearCookies();
	// The request waits for the person, as in a browser, instead of taking the passkey at once.
	await authenticator.presence(false);

	await watchWebAuthn(page);
	const options = countOptions(page);
	await page.goto('/login', { waitUntil: 'networkidle' });
	const field = page.locator('input[name="email"]');
	await expect(field).toHaveAttribute('autocomplete', 'email webauthn');

	await test.step('one conditional request after hydration, and no other while the page waits', async () => {
		await expect.poll(() => webauthnCalls(page).then((c) => conditional(c).length)).toBe(1);
		await field.click();
		await page.mouse.move(10, 10);
		await page.waitForTimeout(2_000);
		expect(options()).toBe(1);
		expect(conditional(await webauthnCalls(page))).toEqual([
			{ mediation: 'conditional', aborted: false }
		]);
	});

	await test.step('the button aborts it first and signs in, to the notes', async () => {
		await authenticator.press(page.getByTestId('passkey-sign-in'));
		await expect(page).toHaveURL(/\/notes/);
	});
});

test('the email post and the code step abort the request, and the email field starts it again', async ({
	page
}) => {
	// Without an authenticator Chrome ends a conditional request at once; with one and no
	// presence it waits, as in a browser that offers passkeys.
	const authenticator = await addVirtualAuthenticator(page);
	await authenticator.presence(false);
	await watchWebAuthn(page);
	const options = countOptions(page);
	await page.goto('/login', { waitUntil: 'networkidle' });
	await expect.poll(() => webauthnCalls(page).then((c) => conditional(c).length)).toBe(1);

	await page.locator('input[name="email"]').fill(`e2e-autofill-code-${Date.now()}@example.test`);
	await page.locator('form:has(input[name="email"]) button[type="submit"]').click();
	await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
	await page.waitForTimeout(1_000);
	expect(conditional(await webauthnCalls(page))).toEqual([
		{ mediation: 'conditional', aborted: true }
	]);
	expect(options()).toBe(1);

	await page.getByRole('button', { name: 'Use another email' }).click();
	await expect(page.locator('input[name="email"]')).toBeVisible();
	await expect.poll(() => webauthnCalls(page).then((c) => conditional(c).length)).toBe(2);
	expect(conditional(await webauthnCalls(page))[1]).toEqual({
		mediation: 'conditional',
		aborted: false
	});
	expect(options()).toBe(2);
	expect(await page.getByTestId('passkey-error').count()).toBe(0);
});

test('a browser without passkey autofill asks for nothing, and the button still works', async ({
	page
}) => {
	await page.addInitScript(() => {
		Object.defineProperty(PublicKeyCredential, 'isConditionalMediationAvailable', {
			value: undefined
		});
	});
	const options = countOptions(page);
	await page.goto('/login', { waitUntil: 'networkidle' });
	await page.waitForTimeout(1_500);
	expect(options()).toBe(0);
	await expect(page.getByTestId('passkey-sign-in')).toBeVisible();
});

test('without scripts the page asks for no passkey options', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
	const page = await context.newPage();
	const options = countOptions(page);
	await page.goto('/login', { waitUntil: 'networkidle' });
	await expect(page.locator('input[name="email"]')).toHaveAttribute(
		'autocomplete',
		'email webauthn'
	);
	expect(options()).toBe(0);
	await context.close();
});
