import { expect, test, type Locator } from './helpers/test';
import { createTokenInUi, signUp } from './helpers/flows';
import { usableWidth } from './helpers/layout';
import { connectWithToken } from './helpers/mcp-client';

/**
 * The signed-in header on a phone and on a wide screen, and diagrams in the version history.
 * `header.e2e.ts` compares the header across the site and the app, signed in and out.
 */

async function middle(locator: Locator): Promise<number> {
	const box = (await locator.boundingBox())!;
	return box.y + box.height / 2;
}

test('on a phone the signed-in header keeps one line, with the rest in a menu', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await signUp(page, `e2e-header-${Date.now()}@example.test`);
	const header = page.getByTestId('site-header');
	const nav = header.getByRole('navigation', { name: 'Main' });
	const logo = header.getByRole('link', { name: /home$/ });
	const notes = nav.getByRole('link', { name: 'Notes' });
	const menu = nav.getByRole('button', { name: 'Menu' });

	await test.step('one line: every item sits on the same row', async () => {
		for (const item of [logo, notes, menu]) await expect(item).toBeVisible();
		const row = await middle(logo);
		for (const item of [notes, menu]) {
			expect(Math.abs((await middle(item)) - row)).toBeLessThan(8);
		}
		// Search lives in the notes panel, not in the header.
		await expect(header.getByRole('link', { name: 'Search' })).toHaveCount(0);
		await expect(header.getByRole('search')).toHaveCount(0);
		// One row of 44 px, 12 px above and below it, and the 24 px logo line.
		expect((await header.boundingBox())!.height).toBeLessThan(100);
		// Settings and Sign out wait in the menu; the language switch is in the footer.
		await expect(nav.getByRole('link', { name: 'Settings' })).toHaveCount(0);
		await expect(header.getByRole('navigation', { name: 'Language' })).toHaveCount(0);
		const width = await page.evaluate(() => document.documentElement.scrollWidth);
		expect(width).toBeLessThanOrEqual(390);
	});

	await test.step('the menu opens and closes from the keyboard', async () => {
		// The button only works once the page has hydrated.
		await page.waitForLoadState('networkidle');
		await menu.focus();
		await page.keyboard.press('Enter');
		await expect(menu).toHaveAttribute('aria-expanded', 'true');
		await expect(nav.getByRole('link', { name: 'Settings' })).toBeVisible();
		await expect(nav.getByRole('button', { name: 'Sign out' })).toBeVisible();
		await expect(header.getByRole('navigation', { name: 'Language' })).toHaveCount(0);
		await page.keyboard.press('Tab');
		await expect(nav.getByRole('link', { name: 'Settings' })).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(menu).toHaveAttribute('aria-expanded', 'false');
		await expect(menu).toBeFocused();
		await expect(nav.getByRole('link', { name: 'Settings' })).toHaveCount(0);
	});

	await test.step('a tap on an item goes there and closes the menu', async () => {
		await menu.click();
		await nav.getByRole('link', { name: 'Settings' }).click();
		await expect(page).toHaveURL(/\/settings\/connections/);
		await expect(menu).toHaveAttribute('aria-expanded', 'false');
	});

	await test.step('on a wide screen everything is in the row and there is no menu', async () => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await expect(menu).toBeHidden();
		await expect(nav.getByRole('link', { name: 'Settings' })).toBeVisible();
		await expect(nav.getByRole('button', { name: 'Sign out' })).toBeVisible();
		await expect(header.getByRole('navigation', { name: 'Language' })).toHaveCount(0);
		expect(
			Math.abs((await middle(nav.getByRole('link', { name: 'Settings' }))) - (await middle(logo)))
		).toBeLessThan(8);
	});
});

test('the header ends in the logo line, with no grey separator', async ({ page }) => {
	await signUp(page, `e2e-header-line-${Date.now()}@example.test`);
	const header = page.getByTestId('site-header');
	const line = header.getByTestId('logo-line');
	const logo = header.getByRole('link', { name: /home$/ });
	// The first thing of each page, 18 px under the line.
	const pages = [
		{ path: '/notes', first: page.getByTestId('notes-aside') },
		{
			path: '/settings/connections',
			first: page.getByRole('heading', { level: 1, name: 'Settings' })
		}
	];

	for (const width of [390, 1440]) {
		await page.setViewportSize({ width, height: 900 });
		for (const { path, first } of pages) {
			await test.step(`${path} at ${width} px`, async () => {
				await page.goto(path, { waitUntil: 'networkidle' });
				await expect(line).toBeVisible();
				await expect(line).toHaveAttribute('aria-hidden', 'true');
				await expect(header).toHaveCSS('border-bottom-width', '0px');
				const screen = await usableWidth(page);
				const box = (await line.boundingBox())!;
				expect(box.x).toBeLessThanOrEqual(0.5);
				expect(Math.abs(box.width - screen)).toBeLessThanOrEqual(1);
				expect(Math.abs(box.height - 24)).toBeLessThanOrEqual(1);
				// The line closes the header, about 12 px under the row and 18 px above the page.
				const headerBox = (await header.boundingBox())!;
				expect(Math.abs(headerBox.y + headerBox.height - (box.y + box.height))).toBeLessThan(1);
				const row = (await logo.boundingBox())!;
				expect(box.y - (row.y + row.height)).toBeGreaterThanOrEqual(10);
				expect(box.y - (row.y + row.height)).toBeLessThanOrEqual(14);
				const content = (await first.boundingBox())!;
				expect(Math.abs(content.y - (box.y + box.height) - 18)).toBeLessThanOrEqual(2);
				// More compact than the old header: 125 px from the top to the page at 1440.
				expect(content.y).toBeLessThan(118);
				// Both strokes stay 2.5 px however wide the line is stretched.
				const strokes = await line
					.locator('path')
					.evaluateAll((paths) =>
						paths.map((path) => [
							getComputedStyle(path).strokeWidth,
							path.getAttribute('vector-effect')
						])
					);
				expect(strokes).toEqual([
					['2.5px', 'non-scaling-stroke'],
					['2.5px', 'non-scaling-stroke']
				]);
			});
		}
	}

	await test.step('the homepage has the same header, line and all (decision 0072)', async () => {
		await page.goto('/', { waitUntil: 'networkidle' });
		await expect(line).toHaveCount(1);
		await expect(line).toBeVisible();
		await expect(header).toHaveCSS('border-bottom-width', '0px');
		// Its own line, the band after the hero, stays too: a different drawing in <main>.
		await expect(page.locator('main [data-testid="home-line"]').first()).toBeAttached();
	});
});

test('the version history draws Mermaid diagrams like the note view', async ({ page, baseURL }) => {
	await signUp(page, `e2e-history-mermaid-${Date.now()}@example.test`);
	const token = await createTokenInUi(page, 'Diagram writer');
	const client = await connectWithToken(new URL('/mcp', baseURL), token);
	const diagram = (label: string) =>
		`# Flow\n\n\`\`\`mermaid\ngraph LR\n  A[Idea] --> B[${label}]\n\`\`\`\n`;
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Flow.md', content: diagram('Plan') }
	});
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Flow.md', content: diagram('Launch'), expected_version: 1 }
	});
	await client.close();

	await page.goto('/notes/Flow.md', { waitUntil: 'networkidle' });
	await expect(page.getByTestId('note-content').locator('svg').first()).toBeVisible();

	await page.goto('/history/Flow.md', { waitUntil: 'networkidle' });
	const content = page.getByTestId('history-content');
	await expect(content.locator('svg').first()).toBeVisible();
	await expect(content.locator('code.language-mermaid')).toHaveCount(0);
	await expect(content).toContainText('Launch');
	// Another version draws its own diagram.
	await page.getByTestId('history-list').getByRole('link').last().click();
	await expect(content).toContainText('Plan');
	await expect(content.locator('svg').first()).toBeVisible();
	await expect(content.locator('code.language-mermaid')).toHaveCount(0);
});
