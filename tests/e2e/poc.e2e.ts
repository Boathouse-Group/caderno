import { expect, test } from './helpers/test';
import { CallbackServer } from './helpers/callback-server';
import { authorizeInBrowser, signUp } from './helpers/flows';
import {
	BrowserOAuthProvider,
	connect,
	finishAuthorization,
	startAuthorization,
	textOf
} from './helpers/mcp-client';

/**
 * The first milestone, end to end: sign up with a magic link, connect an assistant
 * through OAuth (PKCE, consent with a scope), write a note over MCP, and read it on the site.
 */

const callbacks = new CallbackServer(31682);
const CALLBACK = callbacks.url;

test.beforeAll(() => callbacks.start());
test.afterAll(() => callbacks.stop());

test('sign up, connect an assistant with a scope, write over MCP, read on the site', async ({
	page,
	baseURL
}) => {
	const serverUrl = new URL('/mcp', baseURL);
	const email = `e2e-${Date.now()}@example.test`;

	await test.step('register with a magic link read from MailPit', async () => {
		await signUp(page, email);
	});

	const writer = new BrowserOAuthProvider(CALLBACK, 'E2E writer');
	await test.step('authorize a read-write connection to all folders (DCR + PKCE S256)', async () => {
		const url = await startAuthorization(serverUrl, writer);
		expect(url.searchParams.get('code_challenge_method')).toBe('S256');
		expect(url.searchParams.get('code_challenge')).toBeTruthy();
		const callback = await authorizeInBrowser(page, callbacks, url, {
			name: 'E2E writer',
			access: 'write',
			folders: 'all'
		});
		expect(callback.searchParams.get('code')).toBeTruthy();
		await finishAuthorization(serverUrl, writer, callback);
		expect(writer.tokens()?.refresh_token).toBeTruthy();
	});

	await test.step('the assistant writes notes with write_note', async () => {
		const client = await connect(serverUrl, writer);
		const tools = (await client.listTools()).tools.map((t) => t.name);
		expect(tools).toEqual(
			expect.arrayContaining(['read_note', 'write_note', 'edit_note', 'search_notes'])
		);
		const written = await client.callTool({
			name: 'write_note',
			arguments: {
				path: 'Projects/Plan.md',
				content:
					'# Launch plan\n\nWe decided to start with [[Diary]] closed.\n\n```mermaid\ngraph LR\n  A[Idea] --> B[Plan]\n```\n'
			}
		});
		expect(textOf(written)).toContain('Created Projects/Plan.md');
		await client.callTool({
			name: 'write_note',
			arguments: { path: 'Personal/Diary.md', content: 'Private thoughts' }
		});
		await client.close();
	});

	await test.step('the note appears in the web reader', async () => {
		await page.goto('/notes');
		const link = page.getByTestId('note-link').filter({ hasText: 'Plan', visible: true }).first();
		await expect(link).toBeVisible();
		await link.click();
		await expect(page).toHaveURL(/\/notes\/Projects\/Plan\.md$/);
		await expect(page.getByTestId('note-title')).toHaveText('Launch plan');
		await expect(page.getByTestId('note-content')).toContainText('We decided to start with');
		await expect(page.getByTestId('note-content').locator('svg').first()).toBeVisible();
		await page.screenshot({ path: test.info().outputPath('note-page.png'), fullPage: true });
	});

	const reader = new BrowserOAuthProvider(CALLBACK, 'E2E reader');
	await test.step('a second connection is read-only and limited to one folder', async () => {
		const url = await startAuthorization(serverUrl, reader);
		const callback = await authorizeInBrowser(page, callbacks, url, {
			name: 'E2E reader',
			access: 'read',
			folders: ['Projects']
		});
		await finishAuthorization(serverUrl, reader, callback);

		const client = await connect(serverUrl, reader);
		const tools = (await client.listTools()).tools.map((t) => t.name);
		expect(tools).toContain('read_note');
		expect(tools).not.toContain('write_note');

		const folders = textOf(await client.callTool({ name: 'list_folders', arguments: {} }));
		expect(folders).toContain('Projects/');
		expect(folders).not.toContain('Personal');

		const outside = await client.callTool({
			name: 'read_note',
			arguments: { path: 'Personal/Diary.md' }
		});
		expect(outside.isError).toBe(true);
		const inside = textOf(
			await client.callTool({ name: 'read_note', arguments: { path: 'Projects/Plan.md' } })
		);
		expect(inside).toContain('Launch plan');
		await client.close();
	});
});
