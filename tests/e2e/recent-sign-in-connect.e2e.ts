import { expect, test, type Page } from './helpers/test';
import { CallbackServer } from './helpers/callback-server';
import { sql } from './helpers/database';
import { createTokenInUi, signUp, waitForCallbackPage } from './helpers/flows';
import { existingEmailIds, firstLink, signInCode, waitForEmail } from './helpers/mailpit';
import {
	BrowserOAuthProvider,
	connect,
	connectWithToken,
	finishAuthorization,
	startAuthorization,
	textOf
} from './helpers/mcp-client';
import { addVirtualAuthenticator, ageSessions, confirmWithCode } from './helpers/recent-sign-in';

/**
 * An assistant's whole connection through /connect (dynamic registration, authorization,
 * consent, the token exchange with PKCE, a call to /mcp): after an old sign-in "Allow" waits for
 * the recent sign-in's window and goes on with what was chosen; after a sign-in made during the
 * authorization there is no window. A new secret for a manual client waits for the window too,
 * and a new passkey sends the account an email.
 */

const callbacks = new CallbackServer(31694);
test.beforeAll(() => callbacks.start());
test.afterAll(() => callbacks.stop());

/**
 * Two folders with a note each, written with a token made while the sign-in is recent, then
 * revoked so the assistant below is within the plan's limit.
 */
async function twoFolders(page: Page, serverUrl: URL, email: string): Promise<void> {
	const token = await createTokenInUi(page, 'Folder writer');
	const writer = await connectWithToken(serverUrl, token);
	await writer.callTool({
		name: 'write_note',
		arguments: { path: 'Projects/Plan.md', content: 'The plan' }
	});
	await writer.callTool({
		name: 'write_note',
		arguments: { path: 'Personal/Diary.md', content: 'Private thoughts' }
	});
	await writer.close();
	// Needed only with a plan that allows a single assistant (the dev plans file); CI's e2e plans allow more.
	await sql(
		`update connection set status = 'revoked', revoked_at = now()
		where name = 'Folder writer' and user_id = (select id from "user" where email = $1)`,
		[email]
	);
}

/** On the connect page: a name, read only, and only the Projects folder. */
async function chooseReadOnlyProjects(page: Page, name: string): Promise<void> {
	await expect(page).toHaveURL(/\/connect\?/);
	await page.waitForLoadState('networkidle');
	await page.locator('input[name="name"]').fill(name);
	await page.locator('input[name="access"][value="read"]').check({ force: true });
	await page.locator('input[name="folders"][value="some"]').check({ force: true });
	await page.getByRole('checkbox', { name: 'Projects', exact: true }).check({ force: true });
}

/** The token exchange with PKCE, then the scope chosen on the connect page at /mcp. */
async function expectReadOnlyProjects(
	serverUrl: URL,
	assistant: BrowserOAuthProvider,
	callback: URL
): Promise<void> {
	expect(callback.searchParams.get('code')).toBeTruthy();
	await finishAuthorization(serverUrl, assistant, callback);
	expect(assistant.tokens()?.access_token).toBeTruthy();
	const client = await connect(serverUrl, assistant);
	const tools = (await client.listTools()).tools.map((t) => t.name);
	expect(tools).toContain('list_folders');
	expect(tools).not.toContain('write_note');
	const folders = textOf(await client.callTool({ name: 'list_folders', arguments: {} }));
	expect(folders).toContain('Projects');
	expect(folders).not.toContain('Personal');
	await client.close();
}

test('after an old sign-in, "Allow" waits for a code and the assistant connects with what was chosen', async ({
	page,
	baseURL
}) => {
	const serverUrl = new URL('/mcp', baseURL);
	const email = `e2e-connect-old-${Date.now()}@example.test`;
	await signUp(page, email);
	await twoFolders(page, serverUrl, email);
	await ageSessions(email);

	await test.step('the window, the code from MailPit, then the client gets its code', async () => {
		const assistant = new BrowserOAuthProvider(callbacks.url, 'E2E old sign-in assistant');
		const url = await startAuthorization(serverUrl, assistant);
		expect(url.searchParams.get('code_challenge_method')).toBe('S256');
		await page.goto(url.href, { waitUntil: 'networkidle' });
		await chooseReadOnlyProjects(page, 'Old sign-in assistant');
		const dialog = page.getByTestId('recent-sign-in-dialog');
		await expect(dialog).toHaveCount(0);

		const callback = callbacks.next(90_000);
		await page.locator('form[action*="/allow"] button[type="submit"]').click();
		await expect(dialog).toBeVisible();
		await expect(dialog).toContainText(
			'To give an assistant access, you need to have signed in within the last 10 minutes.'
		);
		const mail = await confirmWithCode(dialog, email);
		expect(mail).toContain('on the page where you are connecting the assistant');
		const url2 = await callback;
		await waitForCallbackPage(page);
		await expectReadOnlyProjects(serverUrl, assistant, url2);
	});

	await test.step('"Cancel" never needs the window', async () => {
		await ageSessions(email);
		const assistant = new BrowserOAuthProvider(callbacks.url, 'E2E cancelled assistant');
		const url = await startAuthorization(serverUrl, assistant);
		await page.goto(url.href, { waitUntil: 'networkidle' });
		await expect(page).toHaveURL(/\/connect\?/);
		const callback = callbacks.next();
		await page.getByRole('button', { name: 'Cancel', exact: true }).click();
		expect((await callback).searchParams.get('error')).toBe('access_denied');
		await waitForCallbackPage(page);
	});

	await test.step('Better Auth’s consent route refuses a yes from the old session', async () => {
		await ageSessions(email);
		const origin = new URL(baseURL!).origin;
		const yes = await page.request.post('/api/auth/oauth2/consent', {
			headers: { origin },
			data: { accept: true, oauth_query: 'client_id=nobody&sig=none' }
		});
		expect(yes.status()).toBe(403);
		expect(await yes.json()).toMatchObject({ code: 'RECENT_SIGN_IN_REQUIRED' });
		const no = await page.request.post('/api/auth/oauth2/consent', {
			headers: { origin },
			data: { accept: false, oauth_query: 'client_id=nobody&sig=none' }
		});
		expect(await no.json()).not.toMatchObject({ code: 'RECENT_SIGN_IN_REQUIRED' });
	});
});

test('when the server finds the sign-in old after the page opened, the window opens and "Allow" goes on', async ({
	page,
	baseURL
}) => {
	const serverUrl = new URL('/mcp', baseURL);
	const email = `e2e-connect-late-${Date.now()}@example.test`;
	await signUp(page, email);
	await twoFolders(page, serverUrl, email);

	const assistant = new BrowserOAuthProvider(callbacks.url, 'E2E late assistant');
	const url = await startAuthorization(serverUrl, assistant);
	await page.goto(url.href, { waitUntil: 'networkidle' });
	await chooseReadOnlyProjects(page, 'Late assistant');
	// The page loaded with a recent sign-in; it is old by the time "Allow" posts.
	await ageSessions(email);

	const callback = callbacks.next(90_000);
	await page.locator('form[action*="/allow"] button[type="submit"]').click();
	await confirmWithCode(page.getByTestId('recent-sign-in-dialog'), email);
	const url2 = await callback;
	await waitForCallbackPage(page);
	await expectReadOnlyProjects(serverUrl, assistant, url2);
});

test('a sign-in made during the authorization is recent: no window, the assistant connects', async ({
	page,
	browser,
	baseURL
}) => {
	const serverUrl = new URL('/mcp', baseURL);
	const email = `e2e-connect-fresh-${Date.now()}@example.test`;
	await signUp(page, email);
	await twoFolders(page, serverUrl, email);
	// The account's other sessions are old; the one made below is not.
	await ageSessions(email);

	const context = await browser.newContext();
	try {
		const fresh = await context.newPage();
		const assistant = new BrowserOAuthProvider(callbacks.url, 'E2E fresh assistant');
		const url = await startAuthorization(serverUrl, assistant);
		await fresh.goto(url.href, { waitUntil: 'networkidle' });
		await expect(fresh).toHaveURL(/\/login\?/);
		await fresh.locator('input[name="email"]').fill(email);
		const before = await existingEmailIds(email);
		await fresh.locator('form:has(input[name="email"]) button[type="submit"]').click();
		const mail = await waitForEmail(email, 30_000, before);
		await fresh.getByLabel('Code from the email').fill(signInCode(mail.text));
		await fresh.getByTestId('sign-in-code-submit').click();

		await chooseReadOnlyProjects(fresh, 'Fresh assistant');
		const callback = callbacks.next();
		await fresh.locator('form[action*="/allow"] button[type="submit"]').click();
		const url2 = await callback;
		await waitForCallbackPage(fresh);
		await expectReadOnlyProjects(serverUrl, assistant, url2);
	} finally {
		await context.close();
	}
});

test('without JavaScript, "Allow" after an old sign-in shows the code on the page, then goes on', async ({
	page,
	browser,
	baseURL
}) => {
	const serverUrl = new URL('/mcp', baseURL);
	const email = `e2e-connect-nojs-${Date.now()}@example.test`;
	await signUp(page, email);
	await twoFolders(page, serverUrl, email);
	await ageSessions(email);

	const context = await browser.newContext({
		javaScriptEnabled: false,
		storageState: await page.context().storageState()
	});
	try {
		const plain = await context.newPage();
		const assistant = new BrowserOAuthProvider(callbacks.url, 'E2E plain assistant');
		const url = await startAuthorization(serverUrl, assistant);
		await plain.goto(url.href);
		await chooseReadOnlyProjects(plain, 'Plain assistant');
		await plain.locator('form[action*="/allow"] button[type="submit"]').click();

		const steps = plain.getByTestId('recent-sign-in-card');
		await expect(steps).toBeVisible();
		await expect(steps).toContainText('signed in within the last 10 minutes');
		const sentBefore = await existingEmailIds(email);
		await steps.getByTestId('recent-sign-in-send').click();
		const mail = await waitForEmail(email, 30_000, sentBefore);
		await plain
			.getByTestId('recent-sign-in-card')
			.locator('input[name="code"]')
			.fill(signInCode(mail.text));
		await plain.getByTestId('recent-sign-in-confirm').click();
		await expect(plain.getByTestId('recent-sign-in-confirmed')).toContainText(
			'Choose "Allow" again.'
		);

		// The choices came through the code steps: nothing is chosen again.
		await expect(plain.locator('input[name="name"]')).toHaveValue('Plain assistant');
		await expect(plain.locator('input[name="access"][value="read"]')).toBeChecked();
		await expect(plain.locator('input[name="access"][value="write"]')).not.toBeChecked();
		await expect(plain.locator('input[name="folders"][value="some"]')).toBeChecked();
		await expect(plain.getByRole('checkbox', { name: 'Projects', exact: true })).toBeChecked();
		await expect(plain.getByRole('checkbox', { name: 'Personal', exact: true })).not.toBeChecked();
		const callback = callbacks.next();
		await plain.locator('form[action*="/allow"] button[type="submit"]').click();
		const url2 = await callback;
		await waitForCallbackPage(plain);
		await expectReadOnlyProjects(serverUrl, assistant, url2);
	} finally {
		await context.close();
	}
});

test('a new secret for a manual client after an old sign-in waits for the window', async ({
	page
}) => {
	const email = `e2e-rotate-old-${Date.now()}@example.test`;
	await signUp(page, email);
	await page.goto('/settings/connections', { waitUntil: 'networkidle' });
	const form = page.locator('form[action="?/createClient"]');
	await form.locator('input[name="name"]').fill('E2E rotated');
	await form.getByTestId('redirect-preset-gemini-enterprise').click();
	await form.locator('button[type="submit"]').click();
	const sheet = page.getByTestId('client-sheet');
	await expect(sheet).toBeVisible();
	const secret = await sheet
		.getByRole('textbox', { name: 'Client secret', exact: true })
		.inputValue();

	await ageSessions(email);
	await page.goto('/settings/connections', { waitUntil: 'networkidle' });
	await page
		.getByTestId('client-card')
		.filter({ hasText: 'E2E rotated' })
		.locator('form[action="?/rotateClient"] button')
		.click();
	// The recent sign-in first, then the question.
	await confirmWithCode(page.getByTestId('recent-sign-in-dialog'), email);
	await page.getByRole('alertdialog').getByRole('button', { name: 'New secret' }).click();
	await expect(sheet).toContainText('New secret for "E2E rotated"');
	const rotated = await sheet
		.getByRole('textbox', { name: 'Client secret', exact: true })
		.inputValue();
	expect(rotated.length).toBeGreaterThanOrEqual(32);
	expect(rotated === secret, 'the secret changed').toBe(false);
});

test('a new passkey sends the account a service email with its name and no sign-in link', async ({
	page
}) => {
	const email = `e2e-passkey-email-${Date.now()}@example.test`;
	await addVirtualAuthenticator(page);
	// Without the marketing consent: the email is a service one.
	await signUp(page, email);
	const before = await existingEmailIds(email);
	await page.goto('/settings/sign-in', { waitUntil: 'networkidle' });
	await page.getByLabel('Name of the passkey').fill('E2E work laptop');
	await page.getByTestId('passkey-add').click();
	await expect(page.getByTestId('passkey-item')).toContainText('E2E work laptop');

	const mail = await waitForEmail(email, 30_000, before, (s) => s.includes('passkey'));
	expect(mail.subject).toMatch(/^A passkey was added to your .+ account$/);
	expect(mail.text).toContain('The passkey "E2E work laptop" was added to your account on');
	expect(mail.text).toContain('(Lisbon time)');
	expect(mail.text).toContain('remove it now in the Sign-in tab');
	expect(mail.text).toContain('choose "End other sessions"');
	expect(mail.text).toContain('Also check that nobody else has access to your email.');
	expect(firstLink(mail.text, '/settings/sign-in')).toBeTruthy();
	expect(mail.text).not.toContain('/magic-link/verify');
	expect(mail.text).not.toMatch(/^\d{6}$/m);
	expect(mail.text).not.toContain('/email/unsubscribe');
});
