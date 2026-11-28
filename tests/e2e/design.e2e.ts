import { expect, test } from './helpers/test';
import { axeFindings, describeFindings } from './helpers/axe';

/** The design page shows the ui-sdk parts as the pages use them. */

test('the design page passes axe, with the ui-sdk Select open too', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 900 });
	await page.goto('/design', { waitUntil: 'networkidle' });
	expect(describeFindings(await axeFindings(page, '/design'))).toBe('');

	const trigger = page.getByRole('combobox', { name: 'Folder', exact: true });
	await expect(trigger).toHaveText('Projects');
	expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(44);
	await trigger.click();
	const list = page.getByRole('listbox');
	await expect(list).toBeVisible();
	const chosen = list.getByRole('option', { name: 'Projects', exact: true });
	await expect(chosen).toHaveAttribute('aria-selected', 'true');
	expect((await chosen.boundingBox())!.height).toBeGreaterThanOrEqual(44);
	expect(describeFindings(await axeFindings(page, '/design, the select open'))).toBe('');

	// Escape closes the list and gives the focus back to its trigger.
	await page.keyboard.press('Escape');
	await expect(list).toBeHidden();
	await expect(trigger).toBeFocused();

	// The keyboard picks an option too.
	await page.keyboard.press('ArrowDown');
	await expect(list).toBeVisible();
	await list.getByRole('option', { name: 'Diary', exact: true }).hover();
	await list.getByRole('option', { name: 'Diary', exact: true }).click();
	await expect(trigger).toHaveText('Diary');
});

test('the design page lists every part with its source, and shows the toggles', async ({
	page
}) => {
	await page.goto('/design', { waitUntil: 'networkidle' });
	const rows = page.getByTestId('design-parts').getByRole('row');
	// The header row and one row for each part.
	await expect(rows).toHaveCount(17);
	for (const source of ['ui-sdk', 'native', 'ours']) {
		expect(
			await page.locator(`[data-testid="design-parts"] tr[data-source="${source}"]`).count()
		).toBeGreaterThan(0);
	}
	await expect(rows.filter({ hasText: 'Button' }).first()).toContainText('ui-sdk');
	await expect(rows.filter({ hasText: 'Checkbox, RadioCard' })).toContainText('Native');
	await expect(rows.filter({ hasText: 'Spinner' })).toContainText('Ours');

	const toggles = page.getByTestId('design-toggles');
	await expect(toggles.getByRole('button', { name: 'Private' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await expect(toggles.getByRole('button', { name: 'Protected' })).toHaveAttribute(
		'aria-pressed',
		'false'
	);
	// The language switch, as in the footer: a disclosure of links, on the page's language.
	const language = toggles.getByRole('navigation', { name: 'Language' });
	await expect(language.getByTestId('locale-switch-button')).toHaveText('English');
	await language.getByTestId('locale-switch-button').click();
	await expect(language.getByRole('link')).toHaveText(['English', 'Português']);
	await expect(language.getByRole('link', { name: 'English' })).toHaveAttribute(
		'aria-current',
		'true'
	);
	expect(describeFindings(await axeFindings(page, '/design, the language list open'))).toBe('');
	await page.keyboard.press('Escape');
	await expect(language.getByTestId('locale-switch-list')).toBeHidden();
	// The disclosure opens with a click, as the native element does without scripts too.
	await toggles.getByText('Show more').click();
	await expect(toggles.getByText('Short sentences. Big text.')).toBeVisible();
});
