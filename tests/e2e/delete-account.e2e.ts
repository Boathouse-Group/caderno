import { expect, test, type Browser, type Page } from './helpers/test';
import { sql } from './helpers/database';
import { createTokenInUi, signUp } from './helpers/flows';
import { existingEmailIds, waitForEmail } from './helpers/mailpit';
import { connectWithToken } from './helpers/mcp-client';
import { ageSessions, confirmWithCode } from './helpers/recent-sign-in';

/**
 * Deleting one's own account in the settings: the export offered first, what goes and what
 * stays, a recent sign-in, the email typed and a second question, then signed out on the
 * goodbye page with the account, its sessions and its tokens gone. And a folder someone
 * accepted, which goes with the account.
 */

async function userId(email: string): Promise<string | null> {
	const [row] = await sql<{ id: string }>('select id from "user" where email = $1', [email]);
	return row?.id ?? null;
}

/** The status of a call to the connector with a token, without the MCP client's retries. */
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

const deletedEmail = (subject: string) => subject.endsWith('account was deleted');

test('a person deletes their account: sign in again, type the email, confirm, signed out and gone', async ({
	page,
	baseURL
}) => {
	test.setTimeout(180_000);
	const email = `e2e-delete-${Date.now()}@example.test`;
	await signUp(page, email);
	const id = await userId(email);
	// A plan without a limit on assistants, whatever plans the server runs with.
	await sql(
		`insert into user_plan (user_id, plan) values ($1, 'personal')
		on conflict (user_id) do update set plan = 'personal'`,
		[id]
	);
	const token = await createTokenInUi(page, 'Delete e2e token');
	const client = await connectWithToken(new URL('/mcp', baseURL), token);
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Projetos/Plano.md', content: '# Plano\n\nA apagar.' }
	});
	await client.close();
	expect(await mcpStatus(baseURL!, token)).toBe(200);

	await test.step('the Data tab leads to the page, which offers the export and says what goes and stays', async () => {
		await page.goto('/settings/data', { waitUntil: 'networkidle' });
		await page.getByTestId('delete-account-link').click();
		await expect(page).toHaveURL(/\/settings\/data\/delete$/);
		await expect(page.getByRole('link', { name: 'Your data' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await expect(page.getByTestId('delete-export')).toBeVisible();
		// The assistant's note and its folder, and the Demo folder's seven notes and two folders.
		await expect(page.getByTestId('delete-counts')).toContainText(/Notes\s*8\s*Folders\s*3/);
		await expect(page.getByTestId('delete-stays')).toContainText(
			"The changes you made to other people's notes, without your name. The record of your changes to their folders stays for up to 30 days, also without your name."
		);
	});

	await test.step('an old sign-in asks for the code, then the second question, then deletes', async () => {
		await ageSessions(email);
		await page.reload({ waitUntil: 'networkidle' });
		await page.getByTestId('delete-email').fill(email.toUpperCase());
		await page.getByTestId('delete-submit').click();
		await confirmWithCode(page.getByTestId('recent-sign-in-dialog'), email);
		const question = page.getByTestId('confirm-dialog');
		await expect(question).toContainText(`Delete ${email} for good?`);
		const before = await existingEmailIds(email);
		await question.getByRole('button', { name: 'Delete for good' }).click();
		await expect(page).toHaveURL(/\/account-deleted$/);
		await expect(page.getByTestId('account-deleted')).toContainText(
			'everything in it were deleted'
		);
		const mail = await waitForEmail(email, 30_000, before, deletedEmail);
		expect(mail.text).toContain('Your assistants and tokens no longer have access');
	});

	await test.step('signed out, the account gone, and its token refused', async () => {
		expect(await userId(email)).toBeNull();
		const sessions = await sql<{ n: number }>(
			'select count(*)::int as n from session where user_id = $1',
			[id]
		);
		expect(sessions[0].n).toBe(0);
		expect(await mcpStatus(baseURL!, token)).toBe(401);
		await page.goto('/settings/data');
		await expect(page).toHaveURL(/\/login/);
	});
});

test('a wrong email is refused before the question opens, and a right one in other case opens it', async ({
	page
}) => {
	const email = `e2e-delete-typed-${Date.now()}@example.test`;
	await signUp(page, email);
	await page.goto('/settings/data/delete', { waitUntil: 'networkidle' });
	await page.getByTestId('delete-email').fill(`x${email}`);
	await page.getByTestId('delete-submit').click();
	await expect(page.getByTestId('delete-error')).toContainText("That is not your account's email.");
	await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
	expect(await userId(email)).not.toBeNull();

	await page.getByTestId('delete-email').fill(` ${email.toUpperCase()} `);
	await page.getByTestId('delete-submit').click();
	await expect(page.getByTestId('confirm-dialog')).toContainText(`Delete ${email} for good?`);
	await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Cancel' }).click();
	await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
	expect(await userId(email)).not.toBeNull();
});

/** A page with scripts turned off, signed in as the person of `page`. */
async function withoutScripts(browser: Browser, page: Page, baseURL: string) {
	const context = await browser.newContext({
		javaScriptEnabled: false,
		ignoreHTTPSErrors: true,
		baseURL,
		storageState: await page.context().storageState()
	});
	return { context, bare: await context.newPage() };
}

test('without scripts the second question is a step of the page', async ({
	page,
	browser,
	baseURL
}) => {
	const email = `e2e-delete-nojs-${Date.now()}@example.test`;
	await signUp(page, email);
	const { context, bare } = await withoutScripts(browser, page, baseURL!);
	try {
		await bare.goto('/settings/data/delete');
		await bare.getByTestId('delete-email').fill(email);
		await bare.getByTestId('delete-submit').click();
		await expect(bare.getByTestId('delete-card')).toContainText(`Delete ${email} for good?`);
		expect(await userId(email)).not.toBeNull();
		await bare.getByTestId('delete-confirm').click();
		await expect(bare).toHaveURL(/\/account-deleted$/);
		expect(await userId(email)).toBeNull();
	} finally {
		await context.close();
	}
});

test('a person whose folder someone accepted reads that it goes for them, and deletes it with the account', async ({
	page
}) => {
	const stamp = Date.now();
	const email = `e2e-delete-owner-${stamp}@example.test`;
	const other = `e2e-delete-guest-${stamp}@example.test`;
	await signUp(page, other);
	await page.context().clearCookies();
	await signUp(page, email);
	const ownerId = await userId(email);
	const guestId = await userId(other);
	const [f] = await sql<{ id: string }>(
		`insert into folder (owner_id, path) values ($1, 'Partilhada') returning id`,
		[ownerId]
	);
	await sql(
		`insert into share (folder_id, owner_id, grantee_email, grantee_id, access, status, mount_name)
		values ($1, $2, $3, $4, 'read', 'accepted', 'Partilhada')`,
		[f.id, ownerId, other, guestId]
	);

	await page.goto('/settings/data/delete', { waitUntil: 'networkidle' });
	await expect(page.getByTestId('delete-what')).toContainText(
		'Folders you share go for the people who accepted them too, with what they wrote there.'
	);
	await expect(page.getByTestId('delete-shared')).toHaveText(
		'1 folder you share goes for the people who accepted it.'
	);
	await expect(page.getByTestId('delete-refused')).toHaveCount(0);

	await page.getByTestId('delete-email').fill(email);
	await page.getByTestId('delete-submit').click();
	await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Delete for good' }).click();
	await expect(page).toHaveURL(/\/account-deleted$/);
	expect(await userId(email)).toBeNull();
	const shares = await sql<{ n: number }>(
		'select count(*)::int as n from share where grantee_id = $1',
		[guestId]
	);
	expect(shares[0].n).toBe(0);
	expect(await userId(other)).not.toBeNull();
});
