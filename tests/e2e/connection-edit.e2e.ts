import { expect, test, type Page } from './helpers/test';
import { CallbackServer } from './helpers/callback-server';
import { sql } from './helpers/database';
import { authorizeInBrowser, createTokenInUi, signIn } from './helpers/flows';
import { existingEmailIds, signInCode, waitForEmail } from './helpers/mailpit';
import {
	BrowserOAuthProvider,
	connectWithToken,
	finishAuthorization,
	startAuthorization,
	textOf
} from './helpers/mcp-client';

/**
 * Editing a connection or a token in the settings: the same choices as the consent screen,
 * applied at the next request with the same token, a recent sign-in only to add access.
 */

const callbacks = new CallbackServer(31693);

test.beforeAll(() => callbacks.start());
test.afterAll(() => callbacks.stop());

/** Makes every session of the account an hour old: open, but not a recent sign-in. */
async function ageSessions(email: string): Promise<void> {
	await sql(
		`update session set created_at = now() - interval '1 hour'
		where user_id = (select id from "user" where email = $1)`,
		[email]
	);
}

/** What one MCP request with this exact token sees: its tools, and a read of each path. */
async function seenWith(serverUrl: URL, token: string, paths: string[]) {
	const client = await connectWithToken(serverUrl, token);
	try {
		const tools = (await client.listTools()).tools.map((t) => t.name);
		const reads: Record<string, boolean> = {};
		for (const path of paths) {
			const result = await client.callTool({ name: 'read_note', arguments: { path } });
			reads[path] = !result.isError;
		}
		const folders = textOf(await client.callTool({ name: 'list_folders', arguments: {} }));
		return { tools, reads, folders };
	} finally {
		await client.close();
	}
}

function card(page: Page, name: string) {
	return page.getByTestId('connection-card').filter({ hasText: name });
}

test('an assistant gets more access with a code, and less without one, on the same token', async ({
	page,
	baseURL
}) => {
	const serverUrl = new URL('/mcp', baseURL);
	const email = `e2e-edit-${Date.now()}@example.test`;
	await signIn(page, email);

	const writerToken = await createTokenInUi(page, 'E2E setup');
	const setup = await connectWithToken(serverUrl, writerToken);
	for (const [path, content] of [
		['Projects/Plan.md', 'the plan'],
		['Personal/Diary.md', 'the diary']
	]) {
		await setup.callTool({ name: 'write_note', arguments: { path, content } });
	}
	await setup.close();

	const reader = new BrowserOAuthProvider(callbacks.url, 'E2E editable');
	const authorization = await startAuthorization(serverUrl, reader);
	const callback = await authorizeInBrowser(page, callbacks, authorization, {
		name: 'E2E editable',
		access: 'read',
		folders: ['Projects']
	});
	await finishAuthorization(serverUrl, reader, callback);
	const jwt = reader.tokens()!.access_token;
	const paths = ['Projects/Plan.md', 'Personal/Diary.md'];

	const before = await seenWith(serverUrl, jwt, paths);
	expect(before.tools).not.toContain('write_note');
	expect(before.reads).toEqual({ 'Projects/Plan.md': true, 'Personal/Diary.md': false });

	await test.step('more access: read and write, and one more folder, after a code', async () => {
		await ageSessions(email);
		await page.goto('/settings/connections', { waitUntil: 'networkidle' });
		const editable = card(page, 'E2E editable');
		await editable.getByTestId('connection-edit-open').click();
		const form = editable.getByTestId('connection-edit');
		await expect(form).toBeVisible();
		// The edit opens on what the connection has now.
		await expect(form.locator('input[name="access"][value="read"]')).toBeChecked();
		await expect(form.getByRole('checkbox', { name: 'Projects', exact: true })).toBeChecked();
		await form.locator('input[name="access"][value="write"]').check({ force: true });
		await form.getByRole('checkbox', { name: 'Personal', exact: true }).check({ force: true });
		await form.getByTestId('connection-edit-save').click();

		const dialog = page.getByTestId('recent-sign-in-dialog');
		await expect(dialog).toBeVisible();
		const sentBefore = await existingEmailIds(email);
		await dialog.getByTestId('recent-sign-in-send').click();
		await expect(dialog.getByTestId('recent-sign-in-sent')).toContainText(email);
		const mail = await waitForEmail(email, 30_000, sentBefore);
		expect(mail.text).not.toMatch(/https?:\/\//);
		expect(mail.text).toContain('Assistants and tokens');
		await dialog.locator('input[name="code"]').fill(signInCode(mail.text));
		await dialog.getByTestId('recent-sign-in-confirm').click();
		await expect(dialog).toBeHidden();
		await expect(editable.getByTestId('connection-edit-saved')).toBeVisible();
		await expect(editable).toContainText('Read and write');
	});

	const more = await seenWith(serverUrl, jwt, paths);
	expect(more.tools).toContain('write_note');
	expect(more.reads).toEqual({ 'Projects/Plan.md': true, 'Personal/Diary.md': true });

	await test.step('less access: a folder removed, with no code', async () => {
		await ageSessions(email);
		await page.goto('/settings/connections', { waitUntil: 'networkidle' });
		const editable = card(page, 'E2E editable');
		await editable.getByTestId('connection-edit-open').click();
		const form = editable.getByTestId('connection-edit');
		await form.getByRole('checkbox', { name: 'Projects', exact: true }).uncheck({ force: true });
		await form.getByTestId('connection-edit-save').click();
		await expect(editable.getByTestId('connection-edit-saved')).toBeVisible();
		await expect(page.getByTestId('recent-sign-in-dialog')).toBeHidden();
	});

	const less = await seenWith(serverUrl, jwt, paths);
	expect(less.reads).toEqual({ 'Projects/Plan.md': false, 'Personal/Diary.md': true });
	expect(less.folders).not.toContain('Projects');
	const client = await connectWithToken(serverUrl, jwt);
	const refused = await client.callTool({
		name: 'write_note',
		arguments: { path: 'Projects/New.md', content: 'x' }
	});
	expect(refused.isError).toBe(true);
	const found = textOf(
		await client.callTool({ name: 'search_notes', arguments: { query: 'plan' } })
	);
	expect(found).not.toContain('Projects/Plan.md');
	await client.close();

	await test.step('the activity view lists both changes, with the folder names', async () => {
		await page.goto('/settings/activity', { waitUntil: 'networkidle' });
		const changes = page
			.getByTestId('activity-card')
			.filter({ hasText: 'E2E editable' })
			.getByTestId('activity-access-changes');
		await expect(changes).toContainText('Access: Read and write');
		await expect(changes).toContainText('Folders added: Personal');
		await expect(changes).toContainText('Folders removed: Projects');
	});
});

test('a token gets more access without JavaScript, with the code on the page', async ({
	page,
	browser,
	baseURL
}) => {
	const serverUrl = new URL('/mcp', baseURL);
	const email = `e2e-edit-nojs-${Date.now()}@example.test`;
	await signIn(page, email);
	const token = await createTokenInUi(page, 'E2E script', 'read');
	expect((await seenWith(serverUrl, token, [])).tools).not.toContain('write_note');
	await ageSessions(email);

	const context = await browser.newContext({
		javaScriptEnabled: false,
		storageState: await page.context().storageState()
	});
	const plain = await context.newPage();
	await plain.goto('/settings/connections');
	await card(plain, 'E2E script').getByTestId('connection-edit-open').click();
	await expect(plain).toHaveURL(/\?edit=/);
	const save = async () => {
		const form = card(plain, 'E2E script').getByTestId('connection-edit');
		await form.locator('input[name="access"][value="write"]').check({ force: true });
		await form.getByTestId('connection-edit-save').click();
	};
	await save();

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

	// The edit is still open: the change is made again, now with a recent sign-in.
	await save();
	await expect(card(plain, 'E2E script').getByTestId('connection-edit-saved')).toBeVisible();
	expect((await seenWith(serverUrl, token, [])).tools).toContain('write_note');
	await context.close();
});

test('an edit of a revoked connection says it is gone', async ({ page }) => {
	const email = `e2e-edit-gone-${Date.now()}@example.test`;
	await signIn(page, email);
	await createTokenInUi(page, 'E2E gone', 'read');
	await page.goto('/settings/connections', { waitUntil: 'networkidle' });
	const gone = card(page, 'E2E gone');
	await gone.getByTestId('connection-edit-open').click();
	await expect(gone.getByTestId('connection-edit')).toBeVisible();
	await sql(
		`update connection set status = 'revoked', revoked_at = now()
		where name = 'E2E gone' and user_id = (select id from "user" where email = $1)`,
		[email]
	);
	// The same choice needs no sign-in, so the post reaches the edit itself.
	const origin = new URL(page.url()).origin;
	const id = new URL(page.url()).searchParams.get('edit')!;
	const res = await page.request.post('/settings/connections?/edit', {
		form: { id, access: 'read', folders: 'all' },
		headers: { origin }
	});
	expect(res.status()).toBe(404);
});
