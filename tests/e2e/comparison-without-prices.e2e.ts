import { expect, test } from './helpers/test';

/**
 * The comparison page on an app without a pricing file (project `providers`, PRICING_CONFIG
 * empty in playwright.config.ts): no prices section, and the sources only the prices cite are
 * left out of the list, which still holds only cited sources.
 */

test('without a pricing file the comparison has no prices section', async ({ page }) => {
	const response = await page.goto('/comparar', { waitUntil: 'networkidle' });
	expect(response?.status()).toBe(200);
	await expect(page.getByTestId('compare-prices')).toHaveCount(0);
	await expect(page.getByTestId('compare-price-row')).toHaveCount(0);
	await expect(page.getByTestId('compare-row')).toHaveCount(9);
	await expect(page.getByTestId('compare-legend')).toBeVisible();

	for (const id of ['n19', 'm13', 'm14', 'm15', 'o8', 'b13', 'b14']) {
		await expect(page.locator(`#source-${id}`), id).toHaveCount(0);
	}
	// The price sources that other rows still cite show the day of the check.
	for (const id of ['n18', 'o7']) {
		await expect(page.locator(`#source-${id}`), id).toContainText(
			/30 November 2026|30 de novembro de 2026/
		);
	}
	const targets = new Set<string>();
	for (const marker of await page.getByTestId('compare-marker').all()) {
		targets.add((await marker.getAttribute('href'))!);
	}
	await expect(page.locator('#sources li[id^="source-"]')).toHaveCount(targets.size);
	await expect(page.getByTestId('compare-sources-obsidian').locator('li')).toHaveCount(6);
	await expect(page.getByTestId('compare-sources-basicmemory').locator('li')).toHaveCount(12);
});
