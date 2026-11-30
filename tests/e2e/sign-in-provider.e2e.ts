import { expect, test, type Page } from './helpers/test';
import { axeFindings, describeFindings } from './helpers/axe';
import { CallbackServer } from './helpers/callback-server';
import { sql } from './helpers/database';
import { createTokenInUi, sendDueEmails, shareFolder, signUp } from './helpers/flows';
import { existingEmailIds, waitForEmail } from './helpers/mailpit';
import {
	BrowserOAuthProvider,
	connect,
	connectWithToken,
	finishAuthorization,
	startAuthorization,
	textOf
} from './helpers/mcp-client';
import { testProvider } from './helpers/test-provider';

/**
 * Sign-in with an OpenID Connect provider, against the tiny test provider and an app with
 * invite-only sign-ups (playwright.config.ts, project `providers`): the button, sign-up and
 * sign-in, the refusals (no invitation, an email the provider did not verify), joining a
 * magic-link account, a pending share, and the return to an assistant's authorization.
 */

// The last test signs in as the member the first one creates.
test.describe.configure({ mode: 'serial' });

const callbacks = new CallbackServer(31686);
test.beforeAll(() => callbacks.start());
test.afterAll(() => callbacks.stop());

const stamp = Date.now();
const member = `e2e-oidc-${stamp}@${testProvider.allowedDomain}`;

/** Clicks the provider button and signs in at the test provider as `email`. */
async function continueWithProvider(page: Page, email: string, verified = true): Promise<void> {
	await page.getByTestId('provider-sign-in').click();
	await expect(page).toHaveURL(new RegExp(`^${testProvider.issuer}/authorize`));
	await page.getByLabel('Email', { exact: true }).fill(email);
	if (!verified) await page.getByLabel('Email verified').uncheck();
	await page.getByRole('button', { name: 'Continue' }).click();
}

async function usersWith(email: string): Promise<{ id: string }[]> {
	return sql<{ id: string }>('select id from "user" where email = $1', [email]);
}

test('sign up and sign in with the provider, by the same rules as a magic link', async ({
	browser
}) => {
	const page = await (await browser.newContext()).newPage();

	await test.step('the button appears when a provider is configured', async () => {
		await page.goto('/login', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('provider-sign-in')).toHaveText(
			`Continue with ${testProvider.name}`
		);
		// The hosted service with invite-only sign-ups says that it opens soon.
		await expect(page.getByTestId('login-signup-notice')).toHaveText(
			/^\s*\S+ opens soon\. For now, only people who already have an account, or who were invited by someone already using \S+, can sign in\.\s*$/
		);
		await expect(page.getByText('by invitation')).toHaveCount(0);
	});

	await test.step('invite-only: a stranger gets no account', async () => {
		const stranger = `e2e-stranger-${stamp}@example.test`;
		await continueWithProvider(page, stranger);
		await expect(page).toHaveURL(/\/login\?error=SIGNUP_CLOSED/);
		await expect(page.getByTestId('sign-in-error')).toHaveText(
			/^\s*\S+ opens soon, and there is no account for that email yet\. For now, only people who were invited by someone already using \S+ can sign in\.\s*$/
		);
		expect(await usersWith(stranger)).toHaveLength(0);
		// The sign-in page with the provider button and a refusal passes the accessibility audit.
		const found = await axeFindings(page, '/login (provider refusal)');
		expect(found, describeFindings(found)).toEqual([]);
	});

	await test.step('an email the provider did not verify makes no account', async () => {
		const unverified = `e2e-unverified-${stamp}@${testProvider.allowedDomain}`;
		await page.goto('/login', { waitUntil: 'networkidle' });
		await continueWithProvider(page, unverified, false);
		await expect(page.getByTestId('sign-in-error')).toContainText('did not confirm');
		expect(await usersWith(unverified)).toHaveLength(0);
	});

	await test.step('an allowed address signs up, and the sign-up flows run', async () => {
		await page.goto('/login', { waitUntil: 'networkidle' });
		await continueWithProvider(page, member);
		await expect(page).toHaveURL(/\/notes/);
		const [created] = await usersWith(member);
		expect(created).toBeTruthy();
		const [milestone] = await sql<{ first_sign_in_at: Date | null }>(
			'select first_sign_in_at from user_milestone where user_id = $1',
			[created.id]
		);
		expect(milestone?.first_sign_in_at).toBeTruthy();
		await sendDueEmails(page);
		const welcome = await waitForEmail(member, 30_000, new Set(), (s) =>
			s.includes('Your notebook is ready')
		);
		expect(welcome.subject).toContain('Your notebook is ready');
	});

	await test.step('signing in again reuses the account', async () => {
		await page.context().clearCookies();
		await page.goto('/login', { waitUntil: 'networkidle' });
		await continueWithProvider(page, member);
		await expect(page).toHaveURL(/\/notes/);
		expect(await usersWith(member)).toHaveLength(1);
	});

	await test.step('the settings say the provider sign-up skipped the consent, and take it', async () => {
		await page.goto('/settings/data', { waitUntil: 'networkidle' });
		const card = page.getByTestId('emails-card');
		await expect(card.getByTestId('provider-consent')).toContainText(testProvider.name);
		await expect(card.locator('input[name="marketing"]')).not.toBeChecked();
		await card.locator('input[name="marketing"]').check({ force: true });
		await card.getByTestId('emails-save').click();
		await expect(card.getByRole('status')).toContainText('Your choices are saved.');
		await page.reload({ waitUntil: 'networkidle' });
		await expect(card.locator('input[name="marketing"]')).toBeChecked();
		await expect(card.getByTestId('provider-consent')).toHaveCount(0);
		// And withdraw it again, in the same place.
		await card.locator('input[name="marketing"]').uncheck({ force: true });
		await card.getByTestId('emails-save').click();
		await expect(card.getByRole('status')).toContainText('Your choices are saved.');
	});

	await test.step('a person a member shared a folder with may sign up', async () => {
		const token = await createTokenInUi(page, 'Provider script');
		const client = await connectWithToken(new URL('/mcp', page.url()), token);
		await client.callTool({
			name: 'write_note',
			arguments: { path: 'Viagem/Roteiro.md', content: '# Roteiro' }
		});
		await client.close();
		const friend = `e2e-oidc-friend-${stamp}@example.test`;
		await shareFolder(page, 'Viagem', friend, 'read');
		await page.goto('/settings/sharing', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('share-card')).toContainText(friend);

		const friendPage = await (await browser.newContext()).newPage();
		await friendPage.goto('/login', { waitUntil: 'networkidle' });
		await continueWithProvider(friendPage, friend);
		await expect(friendPage).toHaveURL(/\/notes/);
		// Creating the account is not a yes to the folder: it waits for the person's answer.
		await friendPage.goto('/shared', { waitUntil: 'networkidle' });
		await expect(friendPage.getByTestId('shared-card')).toHaveCount(0);
		await friendPage.getByTestId('pending-share').getByTestId('accept-share').click();
		await expect(friendPage.getByTestId('shared-card')).toContainText('@Viagem');
	});
});

test('the magic link says that the service opens soon, the same way for every address', async ({
	browser
}) => {
	const page = await (await browser.newContext()).newPage();
	const sentLine =
		/^\s*If you have no account yet and nobody has invited you, the email will not arrive: \S+ opens soon\.\s*$/;

	await test.step('a stranger sees the line and gets no email', async () => {
		const stranger = `e2e-soon-${stamp}@example.test`;
		await page.goto('/login', { waitUntil: 'networkidle' });
		await page.locator('input[name="email"]').fill(stranger);
		await page.locator('form:has(input[name="email"]) button[type="submit"]').click();
		await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
		await expect(page.getByTestId('login-sent-opening-soon')).toHaveText(sentLine);
		const found = await axeFindings(page, '/login (link sent, opening soon)');
		expect(found, describeFindings(found)).toEqual([]);
		expect(await existingEmailIds(stranger)).toEqual(new Set());
		// A guessed code gets the answer any address would.
		await page.getByLabel('Code from the email').fill('123456');
		await page.getByTestId('sign-in-code-submit').click();
		await expect(page.getByTestId('code-error')).toHaveText(
			'That code is not right or no longer valid. Check the email or ask for a new one.'
		);
	});

	await test.step('an allowed address sees the same screen, and its link arrives', async () => {
		const allowed = `e2e-soon-${stamp}@${testProvider.allowedDomain}`;
		await page.getByRole('button', { name: 'Use another email' }).click();
		await page.locator('input[name="email"]').fill(allowed);
		const before = await existingEmailIds(allowed);
		await page.locator('form:has(input[name="email"]) button[type="submit"]').click();
		await expect(page.getByTestId('login-sent-opening-soon')).toHaveText(sentLine);
		await waitForEmail(allowed, 30_000, before);
	});

	await test.step('in Portuguese too', async () => {
		const pt = await (await browser.newContext({ locale: 'pt-PT' })).newPage();
		await pt.goto('/login', { waitUntil: 'networkidle' });
		await expect(pt.getByTestId('login-signup-notice')).toHaveText(
			/^\s*O \S+ abre brevemente\. Por agora, só entra quem já tem conta ou foi convidado por alguém que já usa o \S+\.\s*$/
		);
		await pt.locator('input[name="email"]').fill(`e2e-soon-pt-${stamp}@example.test`);
		await pt.locator('form:has(input[name="email"]) button[type="submit"]').click();
		await expect(pt.getByTestId('login-sent-opening-soon')).toHaveText(
			/^\s*Se ainda não tens conta e ninguém te convidou, o email não chega: o \S+ abre brevemente\.\s*$/
		);
	});
});

test('a verified provider email joins the magic-link account with that email', async ({
	browser
}) => {
	const email = `e2e-oidc-link-${stamp}@${testProvider.allowedDomain}`;
	const page = await (await browser.newContext()).newPage();
	await signUp(page, email);
	const [original] = await usersWith(email);
	await page.context().clearCookies();

	const providerAccounts = () =>
		sql('select 1 from account where user_id = $1 and provider_id = $2', [original.id, 'oidc']);

	await test.step('an unverified provider email does not join it', async () => {
		await page.goto('/login', { waitUntil: 'networkidle' });
		await continueWithProvider(page, email, false);
		await expect(page.getByTestId('sign-in-error')).toContainText('did not confirm');
		expect(await providerAccounts()).toHaveLength(0);
	});

	await test.step('a verified one signs in to the same account', async () => {
		await page.goto('/login', { waitUntil: 'networkidle' });
		await continueWithProvider(page, email);
		await expect(page).toHaveURL(/\/notes/);
		expect(await usersWith(email)).toEqual([original]);
		expect(await providerAccounts()).toHaveLength(1);
	});
});

test('signing in with the provider resumes an assistant authorization', async ({
	browser,
	baseURL
}) => {
	const serverUrl = new URL('/mcp', baseURL);
	const page = await (await browser.newContext()).newPage();
	const assistant = new BrowserOAuthProvider(callbacks.url, 'E2E provider assistant');
	const url = await startAuthorization(serverUrl, assistant);

	await page.goto(url.href, { waitUntil: 'networkidle' });
	await expect(page).toHaveURL(/\/login\?/);
	await expect(page.getByRole('heading', { level: 1 })).toContainText('E2E provider assistant');
	await continueWithProvider(page, member);

	await expect(page).toHaveURL(/\/connect\?/);
	await page.locator('input[name="name"]').fill('Provider assistant');
	await page.locator('input[name="access"][value="read"]').check({ force: true });
	await page.locator('input[name="folders"][value="all"]').check({ force: true });
	const callback = callbacks.next();
	await page.locator('form[action*="/allow"] button[type="submit"]').click();
	await finishAuthorization(serverUrl, assistant, await callback);

	const client = await connect(serverUrl, assistant);
	expect(textOf(await client.callTool({ name: 'list_notes', arguments: {} }))).toContain(
		'Viagem/Roteiro.md'
	);
	await client.close();
});
