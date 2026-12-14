import { expect, test, type Page } from './helpers/test';
import { axeFindings, describeFindings } from './helpers/axe';
import { choose, createTokenInUi, deleteDemoFolder, shareFolder, signIn } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';
import { sql } from './helpers/database';

/**
 * A folder other people shared moves between the person's own folders from its page: the dialog
 * has no name to change and warns about what assistants see, the tree follows without a reload,
 * the delete dialog of the folder that holds it says where it goes, and it all works without
 * scripts.
 */
test('a shared folder gets a place in a folder of the person', async ({ browser, baseURL }) => {
	test.setTimeout(180_000);
	const stamp = Date.now();
	const friendEmail = `e2e-place-friend-${stamp}@example.test`;
	const ownerPage = await (await browser.newContext()).newPage();
	const page = await (await browser.newContext()).newPage();
	const tree = page.getByRole('navigation', { name: 'Notes and folders' });
	const dialog = page.getByTestId('rename-folder-dialog');

	const write = async (person: Page, notes: [string, string][]) => {
		const client = await connectWithToken(
			new URL('/mcp', baseURL),
			await createTokenInUi(person, 'F')
		);
		for (const [path, content] of notes) {
			await client.callTool({ name: 'write_note', arguments: { path, content } });
		}
		await client.close();
	};
	/** The names of the folders that lead to the shared folder in the tree, from the top. */
	const placeInTree = () =>
		tree
			.locator('li', { has: page.locator('summary', { hasText: 'Works' }) })
			.locator(':scope > details > summary')
			.allInnerTexts()
			.then((names) => names.map((name) => name.trim()));

	/** Moves the shared folder with the dialog of its page. */
	const move = async (path: string, place: string) => {
		await page.goto(`/folder/${path}`, { waitUntil: 'networkidle' });
		await page.getByTestId('folder-rename').click();
		await choose(dialog, 'Inside', place);
		await dialog.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByTestId('folder-renamed')).toContainText('Folder moved.');
	};

	await test.step('the friend accepts a folder and has folders of their own', async () => {
		await signIn(ownerPage, `e2e-place-owner-${stamp}@example.test`);
		await write(ownerPage, [['Works/Plan.md', 'The plan']]);
		await signIn(page, friendEmail);
		await deleteDemoFolder(page);
		await write(page, [
			['Diary/Today.md', 'Today'],
			['Index.md', 'See [[@Works/Plan]].']
		]);
		const [friend] = await sql<{ id: string }>('select id from "user" where email = $1', [
			friendEmail
		]);
		await sql(`update folder set is_private = true where owner_id = $1 and path = 'Diary'`, [
			friend.id
		]);
		await sql(`insert into folder (owner_id, path) values ($1, 'Projects')`, [friend.id]);
		await shareFolder(ownerPage, 'Works', friendEmail);
		await page.goto('/shared', { waitUntil: 'networkidle' });
		await page.getByTestId('accept-share').click();
		await page.getByTestId('shared-card').getByRole('link', { name: 'Open' }).click();
		await expect(page).toHaveURL(/\/folder\/(@|%40)Works$/);
		expect(await placeInTree()).toEqual(['Works']);
	});

	await test.step('the dialog moves it, and the tree follows without a reload', async () => {
		await page.evaluate(() => (document.documentElement.dataset.samePage = 'yes'));
		await page.getByTestId('folder-rename').click();
		await expect(dialog.getByRole('heading')).toHaveText('Move this shared folder');
		await expect(dialog.locator('input[name="name"]')).toHaveCount(0);
		await choose(dialog, 'Inside', 'Projects');
		await expect(dialog.locator('[data-testid^="move-warning"]')).toHaveCount(0);
		// `Projects` becomes protected while the dialog is open: the save shows it and moves nothing.
		const protect = (value: boolean) =>
			sql(
				`update folder set is_protected = ${value} where path = 'Projects'
					and owner_id = (select id from "user" where email = $1)`,
				[friendEmail]
			);
		await protect(true);
		await dialog.getByRole('button', { name: 'Save' }).click();
		await expect(dialog.getByTestId('move-warning-read')).toHaveText(
			'This folder goes into a protected folder: your assistants will only be able to read it.'
		);
		expect(await placeInTree()).toEqual(['Works']);
		await protect(false);
		await dialog.getByRole('button', { name: 'Save' }).click();
		await expect(page).toHaveURL(/\/folder\/Projects\/Works/);
		await expect(page.getByTestId('folder-renamed')).toContainText('Folder moved.');
		await expect(page.getByTestId('folder-renamed')).not.toContainText('Links updated');
		await expect.poll(placeInTree).toEqual(['Projects', 'Works']);
		await expect(page.locator('html')).toHaveAttribute('data-same-page', 'yes');
	});

	await test.step('a link by the name of the folder opens the note at its place', async () => {
		await page.goto('/notes/Index.md', { waitUntil: 'networkidle' });
		await page.getByRole('link', { name: '@Works/Plan' }).click();
		await expect(page).toHaveURL(/\/notes\/Projects\/Works\/Plan/);
		await expect(page.getByText('The plan')).toBeVisible();
	});

	await test.step('a note that is open in another tab goes on moving inside the folder', async () => {
		await sql(
			`insert into folder (owner_id, path) select id, 'Works/Old' from "user" where email = $1`,
			[`e2e-place-owner-${stamp}@example.test`]
		);
		const other = await page.context().newPage();
		await other.goto('/notes/@Works/Plan.md', { waitUntil: 'networkidle' });
		const trail = other.getByRole('navigation', { name: 'Where this note is' });
		await expect(trail).toContainText('Projects');
		await move('Projects/Works', 'Top of the notebook');
		// The tab comes back. Returns closer than the gap between checks count as one.
		await expect(async () => {
			await other.evaluate(() => window.dispatchEvent(new Event('focus')));
			await expect(trail).not.toContainText('Projects', { timeout: 2_500 });
		}).toPass({ timeout: 15_000 });
		await other.getByTestId('note-rename').click();
		const noteDialog = other.getByTestId('rename-note-dialog');
		await choose(noteDialog, 'Folder', 'Works/Old');
		await other.close();
		await move('@Works', 'Projects');
	});

	await test.step('a move while the person edits keeps the text, and the sidebar follows', async () => {
		const other = await page.context().newPage();
		await other.goto('/notes/@Works/Plan.md', { waitUntil: 'networkidle' });
		const marked = other
			.getByTestId('notes-aside')
			.locator('[data-testid="note-link"][aria-current="page"]');
		const newNote = other.getByTestId('create-note-dialog');
		const folder = newNote.getByRole('combobox');
		const startsIn = async (name: RegExp) => {
			await other.getByRole('button', { name: 'New note' }).first().click();
			await expect(folder).toHaveText(name, { timeout: 2_500 });
			await newNote.getByRole('button', { name: 'Cancel' }).click();
		};
		await expect(marked).toHaveText('Plan');
		await startsIn(/^\s*Projects\/Works/);
		await other.getByTestId('note-edit').click();
		const editor = other.getByRole('textbox', { name: 'Note text' });
		await editor.click();
		await other.keyboard.type('Unsaved. ');
		await move('Projects/Works', 'Top of the notebook');
		await expect(async () => {
			await other.evaluate(() => window.dispatchEvent(new Event('focus')));
			await expect(marked).toBeVisible({ timeout: 2_500 });
			await expect(
				other.getByTestId('notes-aside').locator('summary', { hasText: 'Projects' })
			).toHaveCount(1);
			await startsIn(/^\s*Works/);
		}).toPass({ timeout: 20_000 });
		await expect(editor).toContainText('Unsaved.');
		await other.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(other.getByText('Unsaved.')).toBeVisible();
		await other.close();
		await move('@Works', 'Projects');
	});

	await test.step('the folder lists it, and a delete says where it goes', async () => {
		await page.goto('/folder/Projects', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('subfolder-link')).toContainText('Works');
		await page.getByTestId('folder-delete').click();
		const confirm = page.getByTestId('delete-folder-dialog');
		await expect(confirm).toContainText(
			'The folder "Projects" has no notes of yours. The folder "Works", shared with you, is kept and goes back to the top of your notebook.'
		);
		const found = await axeFindings(page, 'delete dialog');
		expect(found, describeFindings(found)).toEqual([]);
		await confirm.getByRole('button', { name: 'Delete folder' }).click();
		await expect(page).toHaveURL(/\/notes$/);
		await expect.poll(placeInTree).toEqual(['Works']);
	});

	await test.step('a private folder warns first', async () => {
		await page.goto('/folder/@Works', { waitUntil: 'networkidle' });
		await page.getByTestId('folder-rename').click();
		await choose(dialog, 'Inside', 'Diary');
		await expect(dialog.getByTestId('move-warning-hidden')).toHaveText(
			'This folder goes into a private folder: your assistants will no longer see it.'
		);
		const found = await axeFindings(page, 'move dialog');
		expect(found, describeFindings(found)).toEqual([]);
		await dialog.getByRole('button', { name: 'Save' }).click();
		await expect(page).toHaveURL(/\/folder\/Diary\/Works/);
		await expect.poll(placeInTree).toEqual(['Diary', 'Works']);
	});

	await test.step('the delete of a folder in a private one says what assistants will see', async () => {
		await sql(
			`insert into folder (owner_id, path) select id, 'Diary/Old' from "user" where email = $1`,
			[friendEmail]
		);
		// A tab that has the dialog open from before the shared folder was there.
		const older = await page.context().newPage();
		await older.goto('/folder/Diary/Old', { waitUntil: 'networkidle' });
		await older.getByTestId('folder-delete').click();
		const asked = older.getByTestId('delete-folder-dialog');
		await expect(asked).toContainText('The folder "Old" is empty.');
		await move('Diary/Works', 'Diary/Old');
		await asked.getByRole('button', { name: 'Delete folder' }).click();
		const warning = 'This folder leaves a private folder: your assistants will see it.';
		await expect(asked.getByTestId('delete-warning')).toContainText(warning);
		const found = await axeFindings(older, 'delete dialog with a warning');
		expect(found, describeFindings(found)).toEqual([]);
		await asked.getByRole('button', { name: 'Cancel' }).click();
		await older.close();
		await page.goto('/folder/Diary/Old', { waitUntil: 'networkidle' });
		await page.getByTestId('folder-delete').click();
		const confirm = page.getByTestId('delete-folder-dialog');
		await expect(confirm.getByTestId('delete-warning')).toContainText(warning);
		await confirm.getByRole('button', { name: 'Cancel' }).click();
		await move('Diary/Old/Works', 'Diary');
	});

	await test.step('it goes back to the top without scripts', async () => {
		const context = await browser.newContext({
			javaScriptEnabled: false,
			ignoreHTTPSErrors: true,
			baseURL,
			storageState: await page.context().storageState()
		});
		const bare = await context.newPage();
		const form = bare.getByTestId('move-in-page');
		await bare.goto('/folder/Diary/Works');
		await bare.getByRole('link', { name: 'Move', exact: true }).click();
		await form.locator('select[name="parent"]').selectOption({ label: 'Top of the notebook' });
		await form.getByRole('button', { name: 'Save' }).click();
		await expect(form.getByTestId('move-warning-private')).toHaveText(
			'This folder leaves a private folder: your assistants will see it.'
		);
		await form.getByRole('button', { name: 'Save' }).click();
		await expect(bare).toHaveURL(/\/folder\/(@|%40)Works/);
		await expect(bare.getByTestId('folder-renamed')).toContainText('Folder moved.');
		await bare.goto('/folder/Diary/Old');
		await bare.getByRole('link', { name: 'Delete folder' }).click();
		await bare.getByTestId('delete-in-page').getByRole('button', { name: 'Delete folder' }).click();
		await expect(bare).toHaveURL(/\/notes\?deletedFolder=Old/);
		await context.close();
	});
});
