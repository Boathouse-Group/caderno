import { expect, test, type Page } from './helpers/test';
import { signUp } from './helpers/flows';

/** Every new account starts with a Demo folder in its language, which the person can delete. */

const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Notes and folders' });

test('a new account opens the Demo folder, sees a diagram, and deletes the folder', async ({
	page
}) => {
	await signUp(page, `e2e-demo-${Date.now()}@example.test`);

	await test.step('the empty notebook keeps its steps and templates beside the Demo folder', async () => {
		await page.goto('/notes', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('onboarding')).toBeVisible();
		await expect(page.getByTestId('template-llm-wiki')).toBeVisible();
		await expect(sidebar(page).locator('summary', { hasText: 'Demo' })).toBeVisible();
		await expect(page.getByTestId('recent').getByTestId('note-link').first()).toContainText(
			'Welcome'
		);
	});

	await test.step('the welcome note opens and links to the other notes', async () => {
		await page.getByTestId('recent').getByTestId('note-link').first().click();
		await expect(page).toHaveURL(/\/notes\/Demo\/Welcome\.md$/);
		const content = page.getByTestId('note-content');
		await expect(content).toContainText('is a markdown notebook that you share with your AI');
		await expect(content.locator('table').first()).toBeVisible();
		await expect(page.getByTestId('note-properties')).toContainText('status');
		for (const width of [390, 1440]) {
			await page.setViewportSize({ width, height: 900 });
			await page.screenshot({
				path: test.info().outputPath(`demo-welcome-${width}.png`),
				fullPage: true
			});
		}
		await content.getByRole('link', { name: 'Mermaid diagrams' }).first().click();
	});

	await test.step('the Mermaid note draws its diagrams', async () => {
		await expect(page).toHaveURL(/\/notes\/Demo\/Mermaid%20diagrams\.md$/);
		const content = page.getByTestId('note-content');
		// Three diagrams; the block that shows how to write one stays code.
		await expect(content.locator('.mermaid-diagram svg')).toHaveCount(3);
		await expect(content.locator('pre code.language-mermaid')).toHaveCount(0);
		await expect(content.locator('.text-danger')).toHaveCount(0);
		for (const width of [390, 1440]) {
			await page.setViewportSize({ width, height: 900 });
			await page.screenshot({
				path: test.info().outputPath(`demo-mermaid-${width}.png`),
				fullPage: true
			});
		}
	});

	await test.step('deleting the folder sends its notes to the recycle bin for good', async () => {
		await page.goto('/folder/Demo', { waitUntil: 'networkidle' });
		await page.getByTestId('folder-delete').click();
		const dialog = page.getByRole('alertdialog', { name: 'Delete this folder?' });
		await dialog.getByRole('button', { name: 'Delete folder' }).click();
		await expect(page).toHaveURL(/\/notes$/);
		await expect(page.getByTestId('deleted-alert')).toContainText('You deleted the folder "Demo".');
		await page.goto('/trash', { waitUntil: 'networkidle' });
		const trashed = page.getByTestId('trash-item').filter({ hasText: 'Demo/Welcome.md' });
		await expect(trashed).toBeVisible();
		await page.goto('/notes', { waitUntil: 'networkidle' });
		await expect(sidebar(page).locator('summary', { hasText: 'Demo' })).toHaveCount(0);
		await expect(page.getByTestId('recent')).toHaveCount(0);
	});
});

test.describe('in Portuguese', () => {
	test.use({ locale: 'pt-PT' });

	test('the Demo folder is in the language of the sign-up', async ({ page }) => {
		await signUp(page, `e2e-demo-pt-${Date.now()}@example.test`);
		await page.goto('/notes', { waitUntil: 'networkidle' });
		await page.getByTestId('recent').getByTestId('note-link').first().click();
		await expect(page).toHaveURL(/\/notes\/Demo\/Boas-vindas\.md$/);
		await expect(page.getByTestId('note-content')).toContainText(
			'guarda notas em markdown que partilhas com o teu assistente de IA'
		);
	});
});
