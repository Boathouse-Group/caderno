import { expect, test, type Page } from './helpers/test';
import { CallbackServer } from './helpers/callback-server';
import { sql } from './helpers/database';
import { authorizeInBrowser, createTokenInUi, signUp } from './helpers/flows';
import { existingEmailIds, signInCode, waitForEmail } from './helpers/mailpit';
import { ageSessions, confirmWithCode } from './helpers/recent-sign-in';
import {
	BrowserOAuthProvider,
	connect,
	connectWithToken,
	finishAuthorization,
	startAuthorization
} from './helpers/mcp-client';

/**
 * The Admin tab, end to end: an account card that shows counts and never what the person
 * wrote, a suspension that every path respects, and the recent sign-in window.
 */

const callbacks = new CallbackServer(31692);
test.beforeAll(() => callbacks.start());
test.afterAll(() => callbacks.stop());

/** Words only the seeded note and folder hold: the admin's pages must never show them. */
const TITLE = 'Zebraplano secreto';
const FOLDER = 'Pasta Quokka';

async function userId(email: string): Promise<string> {
	const [row] = await sql<{ id: string }>('select id from "user" where email = $1', [email]);
	return row.id;
}

/** Signs up an account and makes it an admin. */
async function admin(page: Page, email: string): Promise<string> {
	await signUp(page, email);
	const id = await userId(email);
	await sql(`insert into admin (user_id, source) values ($1, 'admin') on conflict do nothing`, [
		id
	]);
	return id;
}

/** The status of a call to the connector, without the MCP client's retries. */
async function mcpStatus(baseURL: string, token: string): Promise<number> {
	const res = await fetch(new URL('/mcp', baseURL), {
		method: 'POST',
		headers: {
			authorization: `Bearer ${token}`,
			'content-type': 'application/json',
			accept: 'application/json, text/event-stream'
		},
		body: JSON.stringify({
			jsonrpc: '2.0',
			id: 1,
			method: 'initialize',
			params: {
				protocolVersion: '2025-06-18',
				capabilities: {},
				clientInfo: { name: 'e2e', version: '1' }
			}
		})
	});
	return res.status;
}

test('an admin suspends an account, sees only counts, and every path respects it', async ({
	page,
	browser,
	baseURL
}) => {
	const stamp = Date.now();
	const adminEmail = `e2e-admin-${stamp}@example.test`;
	const personEmail = `e2e-person-${stamp}@example.test`;
	const serverUrl = new URL('/mcp', baseURL);

	const personContext = await browser.newContext({ baseURL });
	const person = await personContext.newPage();
	await signUp(person, personEmail);
	// A plan without a limit on assistants, whatever plans the server runs with: a token and an
	// OAuth connection.
	await sql(
		`insert into user_plan (user_id, plan) values ($1, 'personal')
		on conflict (user_id) do update set plan = 'personal'`,
		[await userId(personEmail)]
	);
	const token = await createTokenInUi(person, 'Admin e2e token');
	const client = await connectWithToken(serverUrl, token);
	await client.callTool({
		name: 'write_note',
		arguments: { path: `${FOLDER}/${TITLE}.md`, content: `# ${TITLE}\n\nNada para o admin.` }
	});
	await client.close();
	// An assistant connected through OAuth too.
	const oauth = new BrowserOAuthProvider(callbacks.url, 'Admin e2e client');
	const url = await startAuthorization(serverUrl, oauth);
	const cb = await authorizeInBrowser(person, callbacks, url, {
		name: 'Claude admin test',
		access: 'write',
		folders: 'all'
	});
	await finishAuthorization(serverUrl, oauth, cb);
	const oauthClient = await connect(serverUrl, oauth);
	await oauthClient.listTools();

	await admin(page, adminEmail);
	const personId = await userId(personEmail);

	await test.step('the account card shows counts, never titles or folder names', async () => {
		await page.goto(`/settings/admin?q=${encodeURIComponent(personEmail)}`, {
			waitUntil: 'networkidle'
		});
		await page.getByTestId('admin-search-results').getByRole('link', { name: personEmail }).click();
		const card = page.getByTestId('admin-account');
		await expect(card.getByTestId('admin-account-email')).toHaveText(personEmail);
		await expect(card.getByTestId('admin-account-counts')).toContainText('1');
	});

	await test.step('suspending asks first, then the person sees only the notice', async () => {
		await page.getByTestId('admin-suspend').click();
		await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Suspend' }).click();
		await expect(page.getByTestId('admin-done')).toHaveText('Account suspended.');
		await expect(page.getByTestId('admin-account')).toContainText('Suspended since');

		await person.goto('/notes', { waitUntil: 'networkidle' });
		await expect(person).toHaveURL(/\/suspended$/);
		await expect(person.getByTestId('suspended-notice')).toBeVisible();
		const download = person.waitForEvent('download');
		await person.getByTestId('export-zip').click();
		expect((await download).suggestedFilename()).toMatch(/\.zip$/);
	});

	await test.step('every write path is refused while it lasts', async () => {
		const origin = new URL(baseURL!).origin;
		// A site action (a new note), the import and sharing: all form posts, all sent to the
		// notice, none done.
		for (const path of ['/notes?/create', '/settings/data?/import', '/settings/sharing']) {
			const res = await person.request.post(path, {
				form: { path: 'x.md' },
				headers: { origin },
				maxRedirects: 0
			});
			// The redirect in the form the request expects: a 303, or the JSON of an action's redirect.
			const json = res.headers()['content-type']?.includes('application/json');
			if (json) {
				expect(await res.json(), path).toEqual({
					type: 'redirect',
					status: 303,
					location: '/suspended'
				});
			} else {
				expect(res.status(), path).toBe(303);
				expect(res.headers().location, path).toBe('/suspended');
			}
		}
		// The redirect carries the security headers too, as a page request and as a data request.
		const page = await person.request.get('/notes', { maxRedirects: 0 });
		expect(page.status()).toBe(303);
		expect(page.headers().location).toBe('/suspended');
		const data = await person.request.get('/notes/__data.json', { maxRedirects: 0 });
		expect(await data.json()).toEqual({ type: 'redirect', status: 303, location: '/suspended' });
		for (const res of [page, data]) {
			expect(res.headers()['x-frame-options']).toBe('DENY');
			expect(res.headers()['x-content-type-options']).toBe('nosniff');
			expect(res.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
		}
		// Better Auth's routes and the connector are refused outright.
		const registration = await person.request.get('/api/auth/passkey/generate-register-options');
		expect(registration.status()).toBe(403);
		expect(await mcpStatus(baseURL!, token)).toBe(403);
		await expect(oauthClient.listTools()).rejects.toThrow();
	});

	await test.step('the admin pages hold no content of the account', async () => {
		const pageHtml = await page.content();
		const served = await (
			await page.request.get(
				`/settings/admin?q=${encodeURIComponent(personEmail)}&account=${personId}`
			)
		).text();
		for (const html of [pageHtml, served]) {
			expect(html).toContain(personEmail);
			expect(html).not.toContain('Zebraplano');
			expect(html).not.toContain('Quokka');
		}
		await expect(page.getByTestId('admin-log-rows')).toContainText('Account suspended');
		await expect(page.getByTestId('admin-status')).not.toContainText('Quokka');
	});

	await test.step('reactivating restores everything', async () => {
		await page.getByTestId('admin-reactivate').click();
		await expect(page.getByTestId('admin-done')).toHaveText('Account reactivated.');
		expect(await mcpStatus(baseURL!, token)).toBe(200);
		await person.goto('/notes', { waitUntil: 'networkidle' });
		await expect(person).toHaveURL(/\/notes/);
	});

	await oauthClient.close();
	await personContext.close();
});

test('an action with an old sign-in asks for a code in a window, then goes on', async ({
	page,
	baseURL
}) => {
	const stamp = Date.now();
	const adminEmail = `e2e-admin-code-${stamp}@example.test`;
	const personEmail = `e2e-person-code-${stamp}@example.test`;
	await signUp(page, personEmail);
	await page.context().clearCookies();
	const adminId = await admin(page, adminEmail);
	const personId = await userId(personEmail);
	// A session from an hour ago: open, but not recent enough for the tab's actions.
	await sql(`update session set created_at = now() - interval '1 hour' where user_id = $1`, [
		adminId
	]);

	const address = `/settings/admin?q=${encodeURIComponent(personEmail)}&account=${personId}`;
	await page.goto(address, { waitUntil: 'networkidle' });
	await expect(
		page.getByText('Changes here need a sign-in from the last 10 minutes.')
	).toBeVisible();

	// The server refuses the action outright with an old sign-in.
	const origin = new URL(baseURL!).origin;
	const stale = await page.request.post('/settings/admin?/setPlan', {
		form: { userId: personId, plan: 'personal', endsOn: '' },
		headers: { origin }
	});
	expect(stale.status()).toBe(403);

	// What the admin chose stays chosen across the window.
	const card = page.getByTestId('admin-account');
	await card.getByText('Personal', { exact: true }).click();
	const ends = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
	await card.locator('input[name="endsOn"]').fill(ends);
	await card.getByTestId('admin-set-plan').click();

	const dialog = page.getByTestId('recent-sign-in-dialog');
	await expect(dialog).toBeVisible();
	const before = await existingEmailIds(adminEmail);
	await dialog.getByTestId('recent-sign-in-send').click();
	await expect(dialog.getByTestId('recent-sign-in-sent')).toContainText(adminEmail);
	const mail = await waitForEmail(adminEmail, 30_000, before);
	expect(mail.text).not.toMatch(/https?:\/\//);

	// A wrong code reads as the sign-in page's.
	const code = signInCode(mail.text);
	await dialog.locator('input[name="code"]').fill(code === '000000' ? '111111' : '000000');
	await dialog.getByTestId('recent-sign-in-confirm').click();
	await expect(dialog).toContainText('That code is not right or no longer valid.');

	await dialog.locator('input[name="code"]').fill(code);
	await dialog.getByTestId('recent-sign-in-confirm').click();
	await expect(dialog).toBeHidden();
	await expect(page.getByTestId('admin-done')).toHaveText('Plan changed.');
	await expect(page).toHaveURL(new RegExp(`account=${personId}`));

	const [plan] = await sql<{ plan: string; plan_ends_at: Date }>(
		'select plan, plan_ends_at from user_plan where user_id = $1',
		[personId]
	);
	expect(plan.plan).toBe('personal');
	expect(new Date(plan.plan_ends_at).toISOString().slice(0, 10)).toBe(ends);
	await expect(card.getByTestId('admin-account-plan')).toContainText('Personal until');
	// The form shows the end date in force.
	await expect(card.locator('input[name="endsOn"]')).toHaveValue(ends);
});

test('a person suspended while signed in lands on the notice from a link or a form, never an error page', async ({
	page
}) => {
	const email = `e2e-suspended-live-${Date.now()}@example.test`;
	await signUp(page, email);
	const id = await userId(email);
	const suspend = () =>
		sql('insert into user_suspension (user_id) values ($1) on conflict do nothing', [id]);

	await test.step('an in-app link', async () => {
		await page.goto('/settings/connections', { waitUntil: 'networkidle' });
		// Suspended in another context: this page does not know yet.
		await suspend();
		await page.getByRole('link', { name: 'Sign-in', exact: true }).click();
		await expect(page).toHaveURL(/\/suspended$/);
		await expect(page.getByTestId('suspended-notice')).toBeVisible();
		await expect(page.getByText('Internal Error')).toHaveCount(0);
	});

	await test.step('an enhanced form post', async () => {
		await sql('delete from user_suspension where user_id = $1', [id]);
		await page.goto('/settings/connections', { waitUntil: 'networkidle' });
		await suspend();
		const form = page.locator('form[action="?/createToken"]');
		await form.locator('input[name="name"]').fill('Too late');
		await form.locator('input[name="access"][value="read"]').check({ force: true });
		await form.locator('input[name="folders"][value="all"]').check({ force: true });
		await form.locator('button[type="submit"]').click();
		await expect(page).toHaveURL(/\/suspended$/);
		await expect(page.getByTestId('suspended-notice')).toBeVisible();
		await expect(page.getByText('Internal Error')).toHaveCount(0);
		const [{ n }] = await sql<{ n: string }>(
			`select count(*) as n from connection where user_id = $1`,
			[id]
		);
		expect(Number(n)).toBe(0);
	});
});

test('the plans list shows the Team and Enterprise plans next to the configured ones', async ({
	page
}) => {
	await admin(page, `e2e-admin-plans-${Date.now()}@example.test`);
	await page.goto('/settings/admin');
	const plans = page.getByTestId('admin-plans');
	await expect(plans.getByRole('listitem')).toHaveCount(4);
	// The e2e plans file's `teams` block, read-only.
	const team = plans.getByTestId('admin-plan-team');
	await expect(team).toContainText('Team');
	await expect(team).toContainText("Members' plan Personal");
	await expect(team).toContainText('Seats 3 to 20');
	await expect(team).toContainText('Free trial 21 days, 4 people');
	await expect(team).toContainText('Can be bought Yes');
	await expect(plans.getByTestId('admin-plan-enterprise')).toContainText(
		'Handled by contact, with no price or limits in the configuration.'
	);
});

test.describe('the allow list', () => {
	// The run starts on an empty database, with no sign-ups saved; other tests need it that way.
	test.afterEach(async () => {
		await sql('update instance set signups = null, signup_allow = null');
	});

	test('a change shows in the log right after the save, with its counts', async ({ page }) => {
		const stamp = Date.now();
		const adminEmail = `e2e-admin-allow-${stamp}@example.test`;
		await admin(page, adminEmail);
		await page.goto('/settings/admin', { waitUntil: 'networkidle' });
		const signups = page.getByTestId('admin-signups');
		const allow = signups.locator('textarea[name="allow"]');
		const rows = page.getByTestId('admin-log-rows');

		await allow.fill(`guest-${stamp}@example.test, @allowed-${stamp}.example`);
		await signups.getByTestId('admin-signups-save').click();
		await expect(signups.getByTestId('admin-done')).toHaveText('Sign-ups saved.');
		await expect(allow).toHaveValue(`guest-${stamp}@example.test, @allowed-${stamp}.example`);
		const newest = rows.getByRole('listitem').first();
		await expect(newest).toContainText('Sign-ups saved');
		await expect(newest).toContainText('Addresses added: 2, removed: 0, in the list: 2');
		await expect(newest).toContainText(adminEmail);
		// The log never names the addresses.
		await expect(rows).not.toContainText(`allowed-${stamp}`);

		// After an old sign-in, the window and then the same save.
		await ageSessions(adminEmail);
		await page.reload({ waitUntil: 'networkidle' });
		await allow.fill(`@allowed-${stamp}.example`);
		await signups.getByTestId('admin-signups-save').click();
		await confirmWithCode(page.getByTestId('recent-sign-in-dialog'), adminEmail);
		await expect(signups.getByTestId('admin-done')).toHaveText('Sign-ups saved.');
		await expect(allow).toHaveValue(`@allowed-${stamp}.example`);
		await expect(rows.getByRole('listitem').filter({ hasText: adminEmail })).toHaveCount(2);
		await expect(newest).toContainText('Addresses added: 0, removed: 1, in the list: 1');

		// Saving the same again is a row that says so.
		await signups.getByTestId('admin-signups-save').click();
		await expect(rows.getByRole('listitem').filter({ hasText: adminEmail })).toHaveCount(3);
		await expect(newest).toContainText('Nothing changed');
	});

	test('a form loaded before the list changed does not write a removed address back', async ({
		page
	}) => {
		const stamp = Date.now();
		await admin(page, `e2e-admin-stale-${stamp}@example.test`);
		const guest = `guest-${stamp}@example.test`;
		const domain = `@allowed-${stamp}.example`;
		await sql("update instance set signups = 'invite-only', signup_allow = $1 where id = 1", [
			`${guest}, ${domain}`
		]);
		await page.goto('/settings/admin', { waitUntil: 'networkidle' });
		const signups = page.getByTestId('admin-signups');
		await expect(signups.locator('textarea[name="allow"]')).toHaveValue(`${guest}, ${domain}`);

		// The guest's account is deleted meanwhile, which takes its address out of the list.
		await sql('update instance set signup_allow = $1 where id = 1', [domain]);
		await signups.getByTestId('admin-signups-save').click();
		await expect(signups.getByTestId('admin-error')).toContainText(
			'Reload the page and save again'
		);
		const [row] = await sql<{ signup_allow: string }>(
			'select signup_allow from instance where id = 1'
		);
		expect(row.signup_allow).toBe(domain);

		await page.reload({ waitUntil: 'networkidle' });
		await expect(signups.locator('textarea[name="allow"]')).toHaveValue(domain);
		await signups.getByTestId('admin-signups-save').click();
		await expect(signups.getByTestId('admin-done')).toHaveText('Sign-ups saved.');
	});
});

test('the Admin tab answers 404 to everyone who is not an admin', async ({ page }) => {
	await signUp(page, `e2e-not-admin-${Date.now()}@example.test`);
	const res = await page.goto('/settings/admin');
	expect(res?.status()).toBe(404);
	await expect(page.getByRole('link', { name: 'Admin', exact: true })).toHaveCount(0);
	const moved = await page.request.get('/settings/instance', { maxRedirects: 0 });
	expect(moved.status()).toBe(308);
	expect(moved.headers().location).toBe('/settings/admin');
	// The query goes along: old links with a search or an account still land where they pointed.
	const withQuery = await page.request.get('/settings/instance?q=ana&account=1', {
		maxRedirects: 0
	});
	expect(withQuery.headers().location).toBe('/settings/admin?q=ana&account=1');
	const old = await page.goto('/settings/instance');
	expect(old?.status()).toBe(404);
	await expect(page).toHaveURL(/\/settings\/admin$/);
});
