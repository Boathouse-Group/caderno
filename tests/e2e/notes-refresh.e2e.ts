import { expect, test, type Page } from './helpers/test';
import { createTokenInUi, signUp } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';

/**
 * The notes view shows what an assistant changes, without a reload: when the person comes back
 * to the tab, the tree and the open note refresh; an edit in progress keeps its text and shows
 * the conflict; a note moved elsewhere shows the "gone" notice instead of a 404.
 */

/** The tab goes to the background, as when the person switches to the assistant. */
async function leaveTab(page: Page): Promise<void> {
	await page.evaluate(() => {
		Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
		document.dispatchEvent(new Event('visibilitychange'));
	});
}

/** The tab comes back: visible again and focused. */
async function comeBack(page: Page): Promise<void> {
	await page.evaluate(() => {
		Object.defineProperty(document, 'visibilityState', {
			configurable: true,
			get: () => 'visible'
		});
		document.dispatchEvent(new Event('visibilitychange'));
		window.dispatchEvent(new Event('focus'));
	});
}

/**
 * Comes back to the tab until `shown` passes: two returns closer than the page's minimum gap
 * between checks count as one, so a later return may be needed.
 */
async function comeBackUntil(page: Page, shown: () => Promise<void>): Promise<void> {
	await expect(async () => {
		await comeBack(page);
		await shown();
	}).toPass({ timeout: 15_000 });
}

/** Set once on the page: still there after a refresh proves there was no reload. */
async function markPage(page: Page): Promise<void> {
	await page.evaluate(() => {
		(window as unknown as { refreshMark: string }).refreshMark = 'same page';
	});
}

async function samePage(page: Page): Promise<void> {
	expect(
		await page.evaluate(() => (window as unknown as { refreshMark?: string }).refreshMark)
	).toBe('same page');
}

test('the notes view refreshes when the person comes back to the tab', async ({
	page,
	baseURL
}) => {
	test.setTimeout(120_000);
	await signUp(page, `e2e-refresh-${Date.now()}@example.test`);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'R'));
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Plan.md', content: 'The first plan.' }
	});

	await test.step('a note the assistant writes shows in the tree', async () => {
		await page.goto('/notes', { waitUntil: 'networkidle' });
		await markPage(page);
		const tree = page.getByTestId('notes-aside');
		await expect(tree.getByRole('link', { name: 'From the assistant' })).toHaveCount(0);
		await leaveTab(page);
		await client.callTool({
			name: 'write_note',
			arguments: { path: 'From the assistant.md', content: 'Written while the tab was away.' }
		});
		await comeBackUntil(page, () =>
			expect(tree.getByRole('link', { name: 'From the assistant' })).toBeVisible({
				timeout: 2_000
			})
		);
		await samePage(page);
	});

	await test.step('the open note renders again with the new content', async () => {
		await page.getByTestId('notes-aside').getByRole('link', { name: 'Plan' }).click();
		await expect(page.getByTestId('note-content')).toContainText('The first plan.');
		await markPage(page);
		await leaveTab(page);
		await client.callTool({
			name: 'edit_note',
			arguments: { path: 'Plan.md', content: 'A line from the assistant.', operation: 'append' }
		});
		await comeBackUntil(page, () =>
			expect(page.getByTestId('note-content')).toContainText('A line from the assistant.', {
				timeout: 2_000
			})
		);
		await samePage(page);
	});

	await test.step('a note moved elsewhere shows the notice, not a 404', async () => {
		await leaveTab(page);
		await client.callTool({ name: 'move_note', arguments: { from: 'Plan.md', to: 'Goals.md' } });
		const gone = page.getByTestId('note-gone');
		await comeBackUntil(page, () =>
			expect(gone).toContainText('This note was moved or deleted somewhere else.', {
				timeout: 2_000
			})
		);
		await expect(gone.getByRole('link', { name: 'Go to your notes' })).toHaveAttribute(
			'href',
			/\/notes$/
		);
		await expect(page.getByTestId('note-content')).toContainText('The first plan.');
		await expect(
			page.getByTestId('notes-aside').getByRole('link', { name: 'Goals' })
		).toBeVisible();
		await samePage(page);
	});

	await client.close();
});

test('an edit in progress keeps its text and shows the conflict at once', async ({
	page,
	baseURL
}) => {
	test.setTimeout(120_000);
	await signUp(page, `e2e-refresh-edit-${Date.now()}@example.test`);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'E'));
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Draft.md', content: 'The draft.' }
	});

	await page.goto('/notes/Draft.md', { waitUntil: 'networkidle' });
	await page.getByTestId('note-edit').click();
	const editor = page.getByRole('textbox', { name: 'Note text' });
	await editor.click();
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type(' My unsaved words.');
	await expect(editor).toContainText('My unsaved words.');

	await leaveTab(page);
	await client.callTool({
		name: 'edit_note',
		arguments: { path: 'Draft.md', content: 'The assistant was here.', operation: 'append' }
	});
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Another.md', content: 'Another note.' }
	});
	const alert = page.getByRole('alert').filter({ hasText: 'This note changed meanwhile' });
	await comeBackUntil(page, () =>
		expect(alert).toContainText(
			'This note changed somewhere else while you were editing, by an assistant or another person.',
			{ timeout: 2_000 }
		)
	);
	await expect(alert.getByRole('button', { name: 'Reload' })).toBeVisible();
	// The tree refreshed; the editor kept the person's text and did not take the new version.
	await expect(
		page.getByTestId('notes-aside').getByRole('link', { name: 'Another' })
	).toBeVisible();
	await expect(editor).toContainText('My unsaved words.');
	await expect(editor).not.toContainText('The assistant was here.');

	await test.step('saving still gets the conflict', async () => {
		await page.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(alert).toBeVisible();
		await expect(editor).toContainText('My unsaved words.');
	});

	await test.step('Reload brings the new version into the editor', async () => {
		await alert.getByRole('button', { name: 'Reload' }).click();
		await expect(editor).toContainText('The assistant was here.');
		await expect(alert).toHaveCount(0);
	});

	await client.close();
});

test('a new note at the path of the one being edited counts as gone, and a save gets the conflict', async ({
	page,
	baseURL
}) => {
	test.setTimeout(120_000);
	await signUp(page, `e2e-refresh-same-path-${Date.now()}@example.test`);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'P'));
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Plano.md', content: 'O plano.' }
	});

	await page.goto('/notes/Plano.md', { waitUntil: 'networkidle' });
	await page.getByTestId('note-edit').click();
	const editor = page.getByRole('textbox', { name: 'Note text' });
	await editor.click();
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type(' O meu texto.');

	await leaveTab(page);
	// The new note has version 1, like the note the form was loaded with.
	await client.callTool({
		name: 'move_note',
		arguments: { from: 'Plano.md', to: 'Arquivo/Plano.md' }
	});
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Plano.md', content: 'O plano novo.' }
	});
	await comeBackUntil(page, () =>
		expect(page.getByTestId('note-gone')).toContainText(
			'This note was moved or deleted somewhere else.',
			{ timeout: 2_000 }
		)
	);
	await expect(editor).toContainText('O meu texto.');

	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(
		page.getByRole('alert').filter({ hasText: 'This note changed meanwhile' })
	).toBeVisible();
	await expect(editor).toContainText('O meu texto.');
	const read = await client.callTool({ name: 'read_note', arguments: { path: 'Plano.md' } });
	const [first] = read.content as { type: string; text: string }[];
	expect(first.text).toContain('O plano novo.');
	expect(first.text).not.toContain('O meu texto.');

	await client.close();
});

test('saving a note moved elsewhere before a check shows the notice and keeps the text', async ({
	page,
	baseURL
}) => {
	test.setTimeout(120_000);
	await signUp(page, `e2e-refresh-save-gone-${Date.now()}@example.test`);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'G'));
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Plano.md', content: 'O plano.' }
	});

	await page.goto('/notes/Plano.md', { waitUntil: 'networkidle' });
	await page.getByTestId('note-edit').click();
	const editor = page.getByRole('textbox', { name: 'Note text' });
	await editor.click();
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type(' O meu texto.');
	await client.callTool({
		name: 'move_note',
		arguments: { from: 'Plano.md', to: 'Arquivo/Plano.md' }
	});

	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByTestId('note-gone')).toContainText(
		'This note was moved or deleted somewhere else.'
	);
	await expect(editor).toContainText('O meu texto.');
	await expect(
		page.getByRole('alert').filter({ hasText: 'We could not save the note.' })
	).toHaveCount(0);
	const read = await client.callTool({
		name: 'read_note',
		arguments: { path: 'Arquivo/Plano.md' }
	});
	const [first] = read.content as { type: string; text: string }[];
	expect(first.text).not.toContain('O meu texto.');

	await client.close();
});

test('a refresh keeps the text typed in the search box and in the share form', async ({
	page,
	baseURL
}) => {
	test.setTimeout(120_000);
	await signUp(page, `e2e-refresh-typed-${Date.now()}@example.test`);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'T'));
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Casa/Plan.md', content: 'The zebracorn plan for the house.' }
	});

	await test.step('the search box', async () => {
		await page.goto('/search?q=zebracorn', { waitUntil: 'networkidle' });
		await markPage(page);
		const results = page.getByTestId('search-results');
		await expect(results.getByRole('link')).toHaveCount(1);
		const box = page.getByTestId('search-input');
		await box.fill('zebracorn garden');
		await leaveTab(page);
		await client.callTool({
			name: 'write_note',
			arguments: { path: 'Casa/Plan B.md', content: 'Another zebracorn.' }
		});
		await comeBackUntil(page, () =>
			expect(results.getByRole('link')).toHaveCount(2, { timeout: 2_000 })
		);
		await expect(box).toHaveValue('zebracorn garden');
		await samePage(page);
	});

	await test.step('the share form in the folder page', async () => {
		await page.goto('/folder/Casa?share', { waitUntil: 'networkidle' });
		await markPage(page);
		const form = page.getByTestId('share-in-page');
		const email = form.locator('input[name="email"]');
		await email.fill('someone@example.test');
		await form.locator('input[name="access"][value="write"]').check({ force: true });
		await leaveTab(page);
		await client.callTool({
			name: 'write_note',
			arguments: { path: 'Casa/From the assistant.md', content: 'Written meanwhile.' }
		});
		await comeBackUntil(page, () =>
			expect(
				page.getByTestId('folder-contents').getByRole('link', { name: /From the assistant/ })
			).toBeVisible({ timeout: 2_000 })
		);
		await expect(email).toHaveValue('someone@example.test');
		await expect(form.locator('input[name="access"][value="write"]')).toBeChecked();
		await samePage(page);
	});

	await client.close();
});
