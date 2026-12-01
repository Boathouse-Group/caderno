import { expect, test } from './helpers/test';
import { CallbackServer } from './helpers/callback-server';
import { authorizeInBrowser, signIn, waitForCallbackPage } from './helpers/flows';
import { waitForEmail } from './helpers/mailpit';
import {
	BrowserOAuthProvider,
	connect,
	connectWithToken,
	finishAuthorization,
	startAuthorization,
	textOf
} from './helpers/mcp-client';

/**
 * Settings, end to end: replacing a connection, API tokens with a scope, private
 * folders, protected folders and notes, and revoking.
 */

const callbacks = new CallbackServer(31683);

test.beforeAll(() => callbacks.start());
test.afterAll(() => callbacks.stop());

test('connections, API tokens, private and protected folders', async ({ page, baseURL }) => {
	const serverUrl = new URL('/mcp', baseURL);
	const email = `e2e-settings-${Date.now()}@example.test`;
	await signIn(page, email);

	const first = new BrowserOAuthProvider(callbacks.url, 'E2E settings client');
	await test.step('connect an assistant and write a few notes', async () => {
		const url = await startAuthorization(serverUrl, first);
		const cb = await authorizeInBrowser(page, callbacks, url, {
			name: 'Claude test',
			access: 'write',
			folders: 'all'
		});
		await finishAuthorization(serverUrl, first, cb);
		const client = await connect(serverUrl, first);
		for (const path of ['Work/plan.md', 'Home/list.md', 'Rules/r.md']) {
			await client.callTool({ name: 'write_note', arguments: { path, content: `# ${path}` } });
		}
		await client.close();
	});

	await test.step('another client registered under the same name is not offered the old connection', async () => {
		const stranger = new BrowserOAuthProvider(callbacks.url, 'E2E settings client');
		const url = await startAuthorization(serverUrl, stranger);
		await page.goto(url.href, { waitUntil: 'networkidle' });
		await expect(page).toHaveURL(/\/connect\?/);
		await page.locator('input[name="name"]').fill('Claude test');
		await expect(page.locator('input[name="replace"]')).toHaveCount(0);
		const callback = callbacks.next();
		await page.locator('form[action*="/deny"] button[type="submit"]').click();
		expect((await callback).searchParams.get('error')).toBe('access_denied');
		await waitForCallbackPage(page);
	});

	// The same app connecting again: the same registered client.
	const second = new BrowserOAuthProvider(callbacks.url, 'E2E settings client');
	second.saveClientInformation(first.clientInformation()!);
	await test.step('connecting again with the same name replaces the previous connection', async () => {
		const url = await startAuthorization(serverUrl, second);
		const cb = await authorizeInBrowser(page, callbacks, url, {
			name: 'Claude test',
			access: 'write',
			folders: 'all',
			expectReplace: true
		});
		await finishAuthorization(serverUrl, second, cb);
		await expect(connect(serverUrl, first)).rejects.toThrow();
		const client = await connect(serverUrl, second);
		expect(textOf(await client.callTool({ name: 'list_notes', arguments: {} }))).toContain(
			'Work/plan.md'
		);
		await client.close();

		await page.goto('/settings/connections');
		await expect(
			page.getByTestId('connection-card').filter({ hasText: 'Claude test', visible: true })
		).toHaveCount(1);
	});

	await test.step('with a connection, the top block lists it without the link or Copy', async () => {
		await page.goto('/settings/connections', { waitUntil: 'networkidle' });
		const connected = page.getByRole('region', { name: 'Connected assistants' });
		await expect(connected).toBeVisible();
		// The closed "revoked" disclosure inside the block holds the replaced card, hidden.
		const active = connected.getByTestId('connection-card').filter({ visible: true });
		await expect(active).toHaveCount(1);
		await expect(active).toContainText('Claude test');
		await expect(connected.getByRole('textbox')).toHaveCount(0);
		await expect(connected.getByRole('button', { name: 'Copy' })).toHaveCount(0);
		await expect(connected.getByText('Your connector link')).toHaveCount(0);

		// The replaced connection is revoked: its line sits under the list, inside the block.
		const revokedLine = connected.getByTestId('revoked-connections');
		await expect(revokedLine).toHaveCount(1);
		await expect(revokedLine.locator('summary')).toHaveText('1 revoked in the last 30 days');
		await expect(page.getByTestId('revoked-connections')).toHaveCount(1);

		// The guide stays below the list, opening on Claude's steps.
		const guide = page.getByTestId('settings-guide');
		const above = (await connected.boundingBox())!;
		expect((await guide.boundingBox())!.y).toBeGreaterThanOrEqual(above.y + above.height);
		await expect(guide.getByRole('heading', { level: 3 })).toHaveText(/^Connect Claude to /);
	});

	let token = '';
	await test.step('create a read-only API token limited to one folder', async () => {
		await page.goto('/settings/connections', { waitUntil: 'networkidle' });
		await page.locator('form[action="?/createToken"] input[name="name"]').fill('Script');
		await page.locator('input[name="access"][value="read"]').check({ force: true });
		await page.locator('input[name="folders"][value="some"]').check({ force: true });
		await page.getByRole('checkbox', { name: 'Work', exact: true }).check({ force: true });
		await page.locator('form[action="?/createToken"] button[type="submit"]').click();
		token = await page.getByRole('textbox', { name: 'Your token' }).inputValue();
		expect(token).toMatch(/^nbk_/);
		await page.screenshot({
			path: test.info().outputPath('settings-connections.png'),
			fullPage: true
		});

		const client = await connectWithToken(serverUrl, token);
		const tools = (await client.listTools()).tools.map((t) => t.name);
		expect(tools).not.toContain('write_note');
		const listed = textOf(await client.callTool({ name: 'list_notes', arguments: {} }));
		expect(listed).toContain('Work/plan.md');
		expect(listed).not.toContain('Home/list.md');
		await client.close();
	});

	await test.step('a private folder disappears for every assistant', async () => {
		await page.goto('/folder/Work', { waitUntil: 'networkidle' });
		await page.getByTestId('folder-private').click();
		await expect(page.getByTestId('folder-private')).toHaveAttribute('aria-pressed', 'true');

		const viaToken = await connectWithToken(serverUrl, token);
		expect(textOf(await viaToken.callTool({ name: 'list_notes', arguments: {} }))).toBe(
			'(no notes)'
		);
		await viaToken.close();
		const viaOAuth = await connect(serverUrl, second);
		const folders = textOf(await viaOAuth.callTool({ name: 'list_folders', arguments: {} }));
		expect(folders).not.toContain('Work');
		await viaOAuth.close();
	});

	await test.step('protected folders and notes can be read but not changed', async () => {
		await page.goto('/folder/Rules', { waitUntil: 'networkidle' });
		await page.getByTestId('folder-protected').click();
		await expect(page.getByTestId('folder-protected')).toHaveAttribute('aria-pressed', 'true');

		await page.goto('/notes/Home/list.md', { waitUntil: 'networkidle' });
		await page.getByTestId('note-protect').click();
		await expect(page.getByTestId('note-protect')).toHaveAttribute('aria-pressed', 'true');

		const client = await connect(serverUrl, second);
		for (const path of ['Rules/r.md', 'Home/list.md']) {
			expect(textOf(await client.callTool({ name: 'read_note', arguments: { path } }))).toContain(
				path
			);
			const edit = await client.callTool({
				name: 'edit_note',
				arguments: { path, content: 'more' }
			});
			expect(edit.isError).toBe(true);
			expect(textOf(edit)).toContain('read_only');
		}
		await client.close();
	});

	await test.step('revoking a connection and a token stops them at once', async () => {
		await page.goto('/settings/connections', { waitUntil: 'networkidle' });
		for (const name of ['Claude test', 'Script']) {
			await page
				.getByTestId('connection-card')
				.filter({ hasText: name })
				.getByRole('button', { name: /revoke/i })
				.click();
			await page
				.getByRole('alertdialog')
				.getByRole('button', { name: /revoke/i })
				.click();
			await expect(
				page.getByTestId('connection-card').filter({ hasText: name }).getByRole('button')
			).toHaveCount(0);
		}
		await expect(connect(serverUrl, second)).rejects.toThrow();
		await expect(connectWithToken(serverUrl, token)).rejects.toThrow();

		// No connection left: the block is gone and the revoked line closes the page.
		await page.reload({ waitUntil: 'networkidle' });
		await expect(page.getByRole('region', { name: 'Connected assistants' })).toHaveCount(0);
		const revokedLine = page.getByTestId('revoked-connections');
		await expect(revokedLine).toHaveCount(1);
		const clients = (await page.getByRole('region', { name: 'OAuth clients' }).boundingBox())!;
		expect((await revokedLine.boundingBox())!.y).toBeGreaterThanOrEqual(clients.y + clients.height);
		// E4: a security email for each revoked connection.
		const notice = await waitForEmail(email, 30_000, new Set(), (s) => s.includes('Claude test'));
		expect(notice.subject).toContain('was revoked');
	});
});
