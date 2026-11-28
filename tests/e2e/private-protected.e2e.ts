import { expect, test, type Page } from './helpers/test';
import { axeFindings, describeFindings, type AxeFinding } from './helpers/axe';
import { createTokenInUi, signUp } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';

/**
 * Private and protected marks change on the folder and the note themselves; the settings tab
 * only lists them, and each row opens the folder or the note.
 */

async function pressed(page: Page, id: string, value: boolean): Promise<void> {
	await expect(page.getByTestId(id)).toHaveAttribute('aria-pressed', String(value));
}

test('marks change on the folder and the note, and the settings list them', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(240_000);
	await signUp(page, `e2e-marks-${Date.now()}@example.test`);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'M'));
	for (const path of ['Work/plan.md', 'Work/Old/a.md', 'Home/list.md']) {
		await client.callTool({ name: 'write_note', arguments: { path, content: 'Texto.' } });
	}
	await client.close();

	await test.step('the settings tab starts empty and says where marks are changed', async () => {
		await page.goto('/settings/folders', { waitUntil: 'networkidle' });
		await expect(page.getByText('Nothing is private or protected yet')).toBeVisible();
		await expect(page.getByText('open the folder or the note and use its buttons')).toBeVisible();
	});

	await test.step('a folder is marked private from its own page', async () => {
		await page.goto('/folder/Work', { waitUntil: 'networkidle' });
		const priv = page.getByTestId('folder-private');
		await expect(priv).toHaveAccessibleName('Private');
		await expect(page.getByTestId('folder-protected')).toHaveAccessibleName('Protected');
		await pressed(page, 'folder-private', false);
		// Keyboard focus shows the explanation and makes it the button's description.
		await page.getByTestId('folder-share').focus();
		await page.keyboard.press('Tab');
		await expect(priv).toBeFocused();
		await expect(page.getByRole('tooltip')).toContainText('no assistant ever does');
		await expect(priv).toHaveAccessibleDescription(/no assistant ever does/);
		await page.mouse.move(0, 0);
		await page.getByTestId('folder-protected').hover();
		await expect(page.getByRole('tooltip')).toContainText('can read it but never change it');
		await priv.click();
		await pressed(page, 'folder-private', true);
		await pressed(page, 'folder-protected', false);
		await page.reload({ waitUntil: 'networkidle' });
		await pressed(page, 'folder-private', true);

		// A sub-folder shows the mark it takes from above, and cannot remove it.
		await page.goto('/folder/Work/Old', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('folder-private-inherited')).toHaveText(
			'Private through a folder above'
		);
		await expect(page.getByTestId('folder-private')).toHaveCount(0);
		await pressed(page, 'folder-protected', false);
	});

	await test.step('a note is protected from its own page', async () => {
		await page.goto('/notes/Home/list.md', { waitUntil: 'networkidle' });
		const protect = page.getByTestId('note-protect');
		await expect(protect).toHaveAccessibleName('Protect');
		await page.getByTestId('note-favourite').focus();
		await page.keyboard.press('Tab');
		await expect(protect).toBeFocused();
		await expect(page.getByRole('tooltip')).toContainText('can read this note but not change it');
		await expect(protect).toHaveAccessibleDescription(/can read this note but not change it/);
		await protect.click();
		await pressed(page, 'note-protect', true);
	});

	await test.step('the settings list both, and each row opens it', async () => {
		await page.goto('/settings/folders', { waitUntil: 'networkidle' });
		await expect(page.locator('form[action*="flag"]')).toHaveCount(0);
		const folder = page.getByTestId('marked-folder');
		await expect(folder).toHaveCount(1);
		await expect(folder).toContainText('Work');
		await expect(folder).toContainText('Private');
		const note = page.getByTestId('protected-note');
		await expect(note).toHaveCount(1);
		await expect(note).toContainText('list');
		await expect(note).toContainText('Home');
		await folder.click();
		await expect(page).toHaveURL(/\/folder\/Work$/);
		await page.goto('/settings/folders', { waitUntil: 'networkidle' });
		await page.getByTestId('protected-note').click();
		await expect(page).toHaveURL(/\/notes\/Home\/list\.md$/);
	});

	await test.step('removing the mark on the folder takes it off the list', async () => {
		await page.goto('/folder/Work', { waitUntil: 'networkidle' });
		await page.getByTestId('folder-private').click();
		await pressed(page, 'folder-private', false);
		await page.goto('/settings/folders', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('marked-folder')).toHaveCount(0);
		await expect(page.getByTestId('protected-note')).toHaveCount(1);
	});

	await test.step('without scripts the toggles still work', async () => {
		const context = await browser.newContext({
			baseURL,
			javaScriptEnabled: false,
			ignoreHTTPSErrors: true,
			storageState: await page.context().storageState()
		});
		const plain = await context.newPage();
		await plain.goto('/folder/Work');
		await expect(plain.getByTestId('folder-protected')).toHaveAccessibleName('Protected');
		await plain.getByTestId('folder-protected').click();
		await pressed(plain, 'folder-protected', true);
		await pressed(plain, 'folder-private', false);
		await plain.goto('/notes/Home/list.md');
		await plain.getByTestId('note-protect').click();
		await pressed(plain, 'note-protect', false);
		await plain.goto('/settings/folders');
		await expect(plain.getByTestId('marked-folder')).toContainText('Protected');
		await expect(plain.getByTestId('protected-note')).toHaveCount(0);
		await context.close();
	});

	await test.step('axe on the folder view and the settings tab, at 390 and 1440 px', async () => {
		const found: AxeFinding[] = [];
		for (const width of [390, 1440]) {
			await page.setViewportSize({ width, height: 900 });
			for (const path of ['/folder/Work', '/folder/Work/Old', '/settings/folders']) {
				await page.goto(path, { waitUntil: 'networkidle' });
				found.push(...(await axeFindings(page, `${path} at ${width}`)));
			}
			// On a phone each toggle is a 44 px target.
			if (width === 390) {
				await page.goto('/folder/Work', { waitUntil: 'networkidle' });
				await expect
					.poll(async () => (await page.getByTestId('folder-protected').boundingBox())!.height)
					.toBeGreaterThanOrEqual(44);
			}
		}
		expect(describeFindings(found)).toBe('');
	});
});
