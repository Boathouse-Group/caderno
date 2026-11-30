import { expect, test, type Page } from './helpers/test';
import { choose, signUp } from './helpers/flows';

/** Creating, renaming, moving and deleting notes and folders on the site, without an assistant. */

async function writeInEditor(page: Page, text: string): Promise<void> {
	const editor = page.getByRole('textbox', { name: 'Note text' });
	await expect(editor).toBeFocused();
	await page.keyboard.type(text);
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByTestId('note-content')).toContainText(text.replace(/\[\[|\]\]/g, ''));
}

test('create, rename with link update, folder rename, delete and restore', async ({ page }) => {
	await signUp(page, `e2e-manage-${Date.now()}@example.test`);
	await page.waitForLoadState('networkidle');

	await test.step('a folder and a note in it, from the sidebar and the folder page', async () => {
		await page.getByTestId('new-folder').click();
		const folderDialog = page.getByRole('dialog', { name: 'New folder' });
		await expect(folderDialog.getByLabel('Name')).toBeFocused();
		await folderDialog.getByLabel('Name').fill('Projects');
		await folderDialog.getByRole('button', { name: 'Create folder' }).click();
		await expect(page).toHaveURL(/\/folder\/Projects$/);
		await expect(page.getByRole('heading', { level: 1 })).toContainText('Projects');

		await page.getByTestId('folder-new-note').click();
		const noteDialog = page.getByRole('dialog', { name: 'New note' });
		await expect(noteDialog.getByRole('combobox', { name: 'Folder' })).toHaveText('Projects');
		await noteDialog.getByLabel('Name').fill('Plan');
		await noteDialog.getByRole('button', { name: 'Create note' }).click();
		// A new note opens in the editor.
		await expect(page).toHaveURL(/\/notes\/Projects\/Plan\.md$/);
		await writeInEditor(page, 'The plan');
	});

	await test.step('a note at the top that links to it; a taken name is refused', async () => {
		await page.getByTestId('new-note').click();
		let dialog = page.getByRole('dialog', { name: 'New note' });
		await choose(dialog, 'Folder', 'Top of the notebook');
		await dialog.getByLabel('Name').fill('Index');
		await dialog.getByRole('button', { name: 'Create note' }).click();
		await expect(page).toHaveURL(/\/notes\/Index\.md$/);
		await writeInEditor(page, 'See [[Projects/Plan]]');

		await page.getByTestId('new-note').click();
		dialog = page.getByRole('dialog', { name: 'New note' });
		await choose(dialog, 'Folder', 'Top of the notebook');
		await dialog.getByLabel('Name').fill('Index');
		await dialog.getByRole('button', { name: 'Create note' }).click();
		await expect(dialog.getByRole('alert')).toContainText('already in this folder');
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
	});

	await test.step('renaming a note updates the links to it', async () => {
		await page.goto('/notes/Projects/Plan.md', { waitUntil: 'networkidle' });
		await page.getByTestId('note-rename').click();
		const dialog = page.getByRole('dialog', { name: 'Rename or move this note' });
		await expect(dialog.getByLabel('Name')).toHaveValue('Plan');
		await dialog.getByLabel('Name').fill('Roadmap');
		await dialog.getByRole('button', { name: 'Save' }).click();
		await expect(page).toHaveURL(/\/notes\/Projects\/Roadmap\.md$/);
		await expect(page.getByTestId('note-moved')).toContainText('Links updated in 1 note');

		await page.goto('/notes/Index.md', { waitUntil: 'networkidle' });
		await expect(
			page.getByTestId('note-content').getByRole('link', { name: 'Projects/Roadmap' })
		).toHaveAttribute('href', /\/notes\/Projects\/Roadmap\.md$/);
	});

	await test.step('renaming a folder moves its notes and updates the links', async () => {
		await page.goto('/folder/Projects', { waitUntil: 'networkidle' });
		await page.getByTestId('folder-rename').click();
		const dialog = page.getByRole('dialog', { name: 'Rename or move this folder' });
		await dialog.getByLabel('Name').fill('Work');
		await dialog.getByRole('button', { name: 'Save' }).click();
		await expect(page).toHaveURL(/\/folder\/Work$/);
		await expect(page.getByTestId('folder-renamed')).toContainText('Links updated in 1 note');
		// The folder's own list; the sidebar's tree beside it has the same links.
		await expect(page.getByTestId('folder-contents').getByTestId('note-link')).toHaveText(
			/Roadmap/
		);

		// The link in the other note follows the folder.
		await page.goto('/notes/Index.md', { waitUntil: 'networkidle' });
		await page.getByTestId('note-content').getByRole('link', { name: 'Work/Roadmap' }).click();
		await expect(page).toHaveURL(/\/notes\/Work\/Roadmap\.md$/);
		await expect(page.getByTestId('note-content')).toContainText('The plan');
		await page.goto('/notes/Index.md', { waitUntil: 'networkidle' });
	});

	await test.step('a deleted note waits in the recycle bin and comes back', async () => {
		await page.getByTestId('note-delete').click();
		const dialog = page.getByRole('alertdialog', { name: 'Delete this note?' });
		await expect(dialog).toHaveAccessibleDescription(
			'"Index" goes to the recycle bin. You can restore it from there.'
		);
		await dialog.getByRole('button', { name: 'Delete note' }).click();
		await expect(page).toHaveURL(/\/notes$/);
		await expect(page.getByTestId('deleted-alert')).toContainText('"Index" is in the recycle bin');
		await page.getByRole('link', { name: 'Open the recycle bin' }).click();

		const item = page.getByTestId('trash-item').filter({ hasText: 'Index.md' });
		await item.getByRole('button', { name: 'Restore' }).click();
		await expect(page).toHaveURL(/\/notes\/Index\.md$/);
		await expect(page.getByTestId('note-content')).toContainText('See Work/Roadmap');
	});

	await test.step('deleting a folder sends its notes to the recycle bin', async () => {
		await page.goto('/folder/Work', { waitUntil: 'networkidle' });
		await page.getByTestId('folder-delete').click();
		const dialog = page.getByRole('alertdialog', { name: 'Delete this folder?' });
		await expect(dialog).toHaveAccessibleDescription(/^Every note in "Work", sub-folders included/);
		await dialog.getByRole('button', { name: 'Delete folder' }).click();
		await expect(page).toHaveURL(/\/notes$/);
		await expect(page.getByTestId('deleted-alert')).toContainText(
			'You deleted the folder "Work". Its note is in the recycle bin.'
		);
		await page.goto('/trash', { waitUntil: 'networkidle' });
		await expect(
			page.getByTestId('trash-item').filter({ hasText: 'Work/Roadmap.md' })
		).toBeVisible();
	});
});
