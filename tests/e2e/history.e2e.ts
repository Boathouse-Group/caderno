import { expect, test } from './helpers/test';
import { CallbackServer } from './helpers/callback-server';
import { authorizeInBrowser, signUp } from './helpers/flows';
import {
	BrowserOAuthProvider,
	connect,
	finishAuthorization,
	startAuthorization
} from './helpers/mcp-client';

/** Versions with the connection that made them, one-click restore, recycle bin and activity. */

const callbacks = new CallbackServer(31685);

test.beforeAll(() => callbacks.start());
test.afterAll(() => callbacks.stop());

test('history, restore, recycle bin and activity per connection', async ({ page, baseURL }) => {
	const serverUrl = new URL('/mcp', baseURL);
	await signUp(page, `e2e-history-${Date.now()}@example.test`);
	const provider = new BrowserOAuthProvider(callbacks.url, 'E2E history client');
	const url = await startAuthorization(serverUrl, provider);
	const cb = await authorizeInBrowser(page, callbacks, url, {
		name: 'Claude history',
		access: 'write',
		folders: 'all'
	});
	await finishAuthorization(serverUrl, provider, cb);

	const client = await connect(serverUrl, provider);
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Plan.md', content: 'first draft' }
	});
	await client.callTool({
		name: 'edit_note',
		arguments: { path: 'Plan.md', operation: 'replace', old_text: 'first', content: 'second' }
	});
	await client.callTool({ name: 'write_note', arguments: { path: 'Old.md', content: 'keep me' } });
	await client.callTool({ name: 'read_note', arguments: { path: 'Plan.md' } });
	await client.callTool({ name: 'delete_note', arguments: { path: 'Old.md' } });
	await client.close();

	await test.step('the history shows each version and who made it; one click restores', async () => {
		await page.goto('/notes/Plan.md', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('note-history')).toHaveAttribute('href', '/history/Plan.md');
		await page.goto('/history/Plan.md', { waitUntil: 'networkidle' });
		const list = page.getByTestId('history-list');
		await expect(list.getByRole('link')).toHaveCount(2);
		await expect(list).toContainText('Claude history');
		await list.getByRole('link').last().click();
		await expect(page.getByTestId('history-content')).toContainText('first draft');
		await page.getByTestId('restore-version').click();
		await expect(page).toHaveURL(/\/notes\/Plan\.md$/);
		await expect(page.getByTestId('note-content')).toContainText('first draft');
	});

	await test.step('a deleted note waits in the recycle bin and comes back', async () => {
		await page.goto('/trash', { waitUntil: 'networkidle' });
		const item = page.getByTestId('trash-item').filter({ hasText: 'Old.md' });
		await expect(item).toContainText('Claude history');
		await item.getByRole('button', { name: /restore/i }).click();
		await expect(page).toHaveURL(/\/notes\/Old\.md$/);
		await expect(page.getByTestId('note-content')).toContainText('keep me');
	});

	await test.step('activity counts reads and changes per connection', async () => {
		await page.goto('/settings/activity');
		const card = page.getByTestId('activity-card').filter({ hasText: 'Claude history' });
		await expect(card).toContainText('1 read');
		await expect(card).toContainText('4 changes');
		await expect(card.getByRole('link', { name: 'Plan.md' }).first()).toBeVisible();
	});
});
