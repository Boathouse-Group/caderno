import { expect, test, type Locator, type Page } from '@playwright/test';
import type { CallbackServer } from './callback-server';
import { existingEmailIds, firstLink, waitForEmail } from './mailpit';

/**
 * Picks an option of a ui-sdk Select named `label` inside `scope`, as a person does: opens the
 * list from its trigger and presses the option. The list is in the top layer, beside its trigger.
 */
export async function choose(scope: Locator, label: string, option: string): Promise<void> {
	const trigger = scope.getByRole('combobox', { name: label });
	await trigger.click();
	const list = scope.getByRole('listbox');
	await list.getByRole('option', { name: option, exact: true }).click();
	await expect(list).toBeHidden();
	await expect(trigger).toHaveText(option);
}

/**
 * Deletes the Demo folder a new account starts with, as a person does, for a test that needs a
 * notebook with only its own notes. Its notes go to the recycle bin.
 */
export async function deleteDemoFolder(page: Page): Promise<void> {
	await page.goto('/folder/Demo', { waitUntil: 'networkidle' });
	await page.getByTestId('folder-delete').click();
	await page
		.getByRole('alertdialog')
		.getByRole('button', { name: /^(Delete folder|Apagar pasta)$/ })
		.click();
	await expect(page).toHaveURL(/\/notes$/);
}

/**
 * Signs up (or in) with a magic link read from MailPit. Ends on the notes page, after the email
 * tick has run for the account, so a new account's welcome email is already in MailPit.
 */
export async function signUp(
	page: Page,
	email: string,
	opts: { marketing?: boolean } = {}
): Promise<void> {
	await page.goto('/login', { waitUntil: 'networkidle' });
	await page.locator('input[name="email"]').fill(email);
	if (opts.marketing) await page.locator('input[name="marketing"]').check({ force: true });
	const before = await existingEmailIds(email);
	await page.locator('form:has(input[name="email"]) button[type="submit"]').click();
	const mail = await waitForEmail(email, 30_000, before);
	await page.goto(firstLink(mail.text, '/magic-link/verify'));
	await expect(page).toHaveURL(/\/notes/);
	await sendDueEmails(page);
}

/**
 * Signs up (or in) as `signUp` does, without the browser: posts the sign-in form, opens the
 * link of its email with the page's request context, which keeps the session cookie for the
 * page, and runs the email tick. The page is not navigated, so the next step opens a page.
 * For tests whose subject is not the sign-in itself; those use `signUp`.
 */
export async function signIn(page: Page, email: string): Promise<void> {
	const { baseURL } = test.info().project.use;
	if (!baseURL) throw new Error('signIn needs the project baseURL');
	// The language the browser would ask for, which a new account takes when no cookie names one.
	const languages = await page.evaluate(() => [...navigator.languages]);
	const acceptLanguage = languages
		.map((l, i) => (i === 0 ? l : `${l};q=${Math.max(0.1, 1 - i / 10).toFixed(1)}`))
		.join(',');
	const before = await existingEmailIds(email);
	const sent = await page.request.post('/login', {
		form: { email },
		// JSON, as the page's own enhanced form gets it.
		headers: {
			origin: new URL(baseURL).origin,
			accept: 'application/json',
			'accept-language': acceptLanguage,
			'x-sveltekit-action': 'true'
		}
	});
	expect(sent.ok(), `the sign-in form answered ${sent.status()}`).toBe(true);
	expect(((await sent.json()) as { type?: string }).type).toBe('success');
	const mail = await waitForEmail(email, 30_000, before);
	const verified = await page.request.get(firstLink(mail.text, '/magic-link/verify'), {
		headers: { 'accept-language': acceptLanguage },
		maxRedirects: 0
	});
	expect(verified.status(), 'the sign-in link answered').toBeGreaterThanOrEqual(300);
	expect(verified.status(), 'the sign-in link answered').toBeLessThan(400);
	expect(verified.headers().location ?? '').not.toContain('error');
	await sendDueEmails(page);
}

/** Runs the email tick now for the signed-in person only, as the development tool allows. */
export async function sendDueEmails(page: Page): Promise<void> {
	const res = await page.request.post('/dev/email-tick', {
		data: { at: new Date().toISOString() }
	});
	expect(res.ok()).toBe(true);
}

export interface ConnectChoices {
	name: string;
	access: 'read' | 'write';
	folders: 'all' | string[];
	/** Expect the "replace the previous connection" box, and leave it as it is (checked). */
	expectReplace?: boolean;
}

/** Opens the authorization URL in the signed-in browser, fills the connect page and returns the callback URL. */
export async function authorizeInBrowser(
	page: Page,
	callbacks: CallbackServer,
	authorizationUrl: URL,
	choices: ConnectChoices
): Promise<URL> {
	// A form the test just submitted may still be navigating; let it settle, then retry once.
	await page.waitForLoadState('networkidle');
	try {
		await page.goto(authorizationUrl.href, { waitUntil: 'networkidle' });
	} catch (err) {
		if (!String(err).includes('interrupted by another navigation')) throw err;
		await page.waitForLoadState('networkidle');
		await page.goto(authorizationUrl.href, { waitUntil: 'networkidle' });
	}
	await expect(page).toHaveURL(/\/connect\?/);
	await page.locator('input[name="name"]').fill(choices.name);
	await page.locator(`input[name="access"][value="${choices.access}"]`).check({ force: true });
	if (choices.folders === 'all') {
		await page.locator('input[name="folders"][value="all"]').check({ force: true });
	} else {
		await page.locator('input[name="folders"][value="some"]').check({ force: true });
		for (const folder of choices.folders) {
			await page.getByRole('checkbox', { name: folder, exact: true }).check({ force: true });
		}
	}
	const replace = page.locator('input[name="replace"]');
	if (choices.expectReplace) await expect(replace).toBeChecked();
	else await expect(replace).toHaveCount(0);
	const callback = callbacks.next();
	await page.locator('form[action*="/allow"] button[type="submit"]').click();
	const url = await callback;
	await waitForCallbackPage(page);
	return url;
}

/**
 * The callback server answers before the browser finishes loading its page; a navigation
 * started in between aborts. Wait until the browser is on the callback page.
 */
export async function waitForCallbackPage(page: Page): Promise<void> {
	await page.waitForURL((url) => url.pathname === '/callback');
}

/** Creates an API token on the settings page and returns it. */
export async function createTokenInUi(
	page: Page,
	name: string,
	access: 'read' | 'write' = 'write'
): Promise<string> {
	await page.goto('/settings/connections', { waitUntil: 'networkidle' });
	await page.locator('form[action="?/createToken"] input[name="name"]').fill(name);
	await page.locator(`input[name="access"][value="${access}"]`).check({ force: true });
	await page.locator('input[name="folders"][value="all"]').check({ force: true });
	await page.locator('form[action="?/createToken"] button[type="submit"]').click();
	return page.getByRole('textbox', { name: 'Your token' }).inputValue();
}

/**
 * Starts a team trial as a person does: "Choose Team" in the plan card opens the team offer in
 * a window, and its trial form takes the team's name. Ends on the Team tab of the new admin.
 */
export async function startTeamTrial(page: Page, teamName: string): Promise<void> {
	await page.goto('/settings/plan', { waitUntil: 'networkidle' });
	await page.getByTestId('plan-card').getByTestId('open-team-offer').click();
	const offer = page.getByTestId('team-offer-dialog');
	await expect(offer).toBeVisible();
	await offer.locator('form[action$="/teamTrial"] input[name="teamName"]').fill(teamName);
	await offer.getByTestId('team-trial-submit').click();
	await expect(page).toHaveURL(/\/settings\/team$/);
	await expect(page.getByTestId('team-card')).toContainText(teamName);
}

/**
 * Shares one of the person's folders from its own page, through the Share dialog, and returns
 * what the page says once it is done.
 */
export async function shareFolder(
	page: Page,
	folder: string,
	email: string,
	access: 'read' | 'write' = 'write'
): Promise<string> {
	const path = folder.split('/').map(encodeURIComponent).join('/');
	await page.goto(`/folder/${path}`, { waitUntil: 'networkidle' });
	await page.getByTestId('folder-share').click();
	const dialog = page.getByTestId('share-folder-dialog');
	await expect(dialog.locator('input[name="email"]')).toBeFocused();
	await dialog.locator('input[name="email"]').fill(email);
	await dialog.locator(`input[name="access"][value="${access}"]`).check({ force: true });
	await dialog.getByRole('button', { name: 'Share', exact: true }).click();
	const done = page.getByTestId('share-done');
	await expect(done).toBeVisible();
	await expect(dialog).toBeHidden();
	return done.innerText();
}
