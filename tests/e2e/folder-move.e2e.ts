import { expect, test } from './helpers/test';
import { createTokenInUi, shareFolder, signIn } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';
import { sql } from './helpers/database';

/**
 * "Rename or move" on the folder page works without scripts: the form in the page moves a
 * folder into another one, shows the warnings for a shared folder on a second step before it
 * moves, says why a move is refused, and the links follow the folder.
 */
test('a folder moves into another folder without scripts', async ({ page, browser, baseURL }) => {
	test.setTimeout(120_000);
	const email = `e2e-folder-move-${Date.now()}@example.test`;
	await signIn(page, email);

	await test.step('the notebook has folders, a link and a shared folder', async () => {
		const client = await connectWithToken(
			new URL('/mcp', baseURL),
			await createTokenInUi(page, 'F')
		);
		for (const [path, content] of [
			['Projects/Plan.md', 'The plan'],
			['Archive/Old.md', 'Old'],
			['Team/Notes.md', 'Team notes'],
			['Personal/Diary.md', 'Diary'],
			['Index.md', 'See [[Projects/Plan]].']
		]) {
			await client.callTool({ name: 'write_note', arguments: { path, content } });
		}
		await client.close();
		const [owner] = await sql<{ id: string }>('select id from "user" where email = $1', [email]);
		await sql(`update folder set is_private = true where owner_id = $1 and path = 'Personal'`, [
			owner.id
		]);
		await shareFolder(page, 'Team', `e2e-folder-move-friend-${Date.now()}@example.test`, 'read');
	});

	const context = await browser.newContext({
		javaScriptEnabled: false,
		ignoreHTTPSErrors: true,
		baseURL,
		storageState: await page.context().storageState()
	});
	const bare = await context.newPage();
	const form = bare.getByTestId('move-in-page');

	await test.step('moving a folder into another one', async () => {
		await bare.goto('/folder/Projects');
		await bare.getByRole('link', { name: 'Rename or move' }).click();
		await expect(bare).toHaveURL(/\/folder\/Projects\?move$/);
		await expect(form.getByRole('heading', { name: 'Rename or move this folder' })).toBeVisible();
		await expect(form.locator('input[name="name"]')).toHaveValue('Projects');
		await form.locator('select[name="parent"]').selectOption('Archive');
		await form.getByRole('button', { name: 'Save' }).click();
		await expect(bare).toHaveURL(/\/folder\/Archive\/Projects/);
		await expect(bare.getByTestId('folder-renamed')).toContainText('Folder moved.');
		await expect(bare.getByTestId('folder-renamed')).toContainText('Links updated in 1 note.');
	});

	await test.step('a move into a shared folder asks first, then moves', async () => {
		await bare.goto('/folder/Archive/Projects?move');
		await form.locator('select[name="parent"]').selectOption('Team');
		await form.getByRole('button', { name: 'Save' }).click();
		await expect(form.getByTestId('move-warning-share')).toHaveText(
			'The people you share "Team" with will see this folder.'
		);
		await expect(form.locator('select[name="parent"]')).toHaveValue('Team');
		await expect(bare.getByTestId('folder-renamed')).toHaveCount(0);
		await form.getByRole('button', { name: 'Save' }).click();
		await expect(bare).toHaveURL(/\/folder\/Team\/Projects/);
		await expect(bare.getByTestId('folder-renamed')).toContainText('Folder moved.');
	});

	await test.step('the link follows the folder', async () => {
		await bare.goto('/notes/Index.md');
		// Without scripts the note shows as plain text (decision 0150): the link is in its text.
		await expect(bare.getByTestId('note-content').locator('.note-plain')).toHaveText(
			'See [[Team/Projects/Plan]].'
		);
	});

	await test.step('a folder leaving a private folder warns that assistants will see it', async () => {
		await bare.goto('/folder/Team/Projects?move');
		await form.locator('select[name="parent"]').selectOption('Personal');
		await form.getByRole('button', { name: 'Save' }).click();
		await expect(bare).toHaveURL(/\/folder\/Personal\/Projects/);

		await bare.goto('/folder/Personal/Projects?move');
		await form.locator('select[name="parent"]').selectOption({ label: 'Top of the notebook' });
		await form.getByRole('button', { name: 'Save' }).click();
		await expect(form.getByTestId('move-warning-private')).toHaveText(
			'This folder leaves a private folder: your assistants will see it.'
		);
		await form.getByRole('button', { name: 'Save' }).click();
		await expect(bare).toHaveURL(/\/folder\/Projects/);
	});

	await test.step('a shared folder cannot go inside a private folder', async () => {
		await bare.goto('/folder/Team?move');
		await form.locator('select[name="parent"]').selectOption('Personal');
		await form.getByRole('button', { name: 'Save' }).click();
		await expect(form.getByRole('alert')).toHaveText(
			'A shared folder cannot go inside a private folder. Stop sharing it first.'
		);
		await bare.goto('/folder/Team');
		await expect(bare.getByRole('heading', { level: 1 })).toContainText('Team');
	});

	await context.close();
});
