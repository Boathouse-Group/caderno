import { expect, test, type Page } from './helpers/test';
import { createTokenInUi, signIn } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';

/**
 * The loading state of a note shows after 300 ms over the body of the note on screen, which keeps
 * its place in the layout and so its scroll for the history entry. The new page comes into view
 * before SvelteKit restores the scroll and follows a link's heading, so a slow note still lands
 * where the history or the link says.
 */

const LONG = 'Loading/Long.md';
const LINKS = 'Loading/Links.md';
const SCROLLED = 'Loading/Scrolled.md';
const OTHER = 'Loading/Other.md';
/** Longer than the 300 ms delay of the loading state, with room to spare on a slow runner. */
const SLOW_MS = 1500;

function paragraphs(from: number, count: number): string {
	return Array.from(
		{ length: count },
		(_, i) => `Paragraph ${from + i}. The text of a long note that fills the screen.`
	).join('\n\n');
}

/** Holds back the data of every page a navigation fetches. */
async function slowNavigation(page: Page) {
	await page.route(/__data\.json/, async (route) => {
		await new Promise((done) => setTimeout(done, SLOW_MS));
		await route.continue();
	});
}

/**
 * Removes the delay once every held request has been continued. A link under the pointer can start
 * a preload that is still held when a step ends, and removing the route while it waits makes
 * Playwright continue it, so its own `route.continue` would then fail.
 */
async function fastNavigation(page: Page) {
	await page.unrouteAll({ behavior: 'wait' });
}

test('a slow note is in view when the scroll and the heading of a link are restored', async ({
	page,
	baseURL
}) => {
	test.setTimeout(180_000);
	await signIn(page, `e2e-note-loading-${Date.now()}@example.test`);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'L'));
	try {
		await client.callTool({
			name: 'write_note',
			arguments: {
				path: LONG,
				content: `# Long\n\n${paragraphs(1, 60)}\n\n## Target section\n\n${paragraphs(61, 60)}`
			}
		});
		await client.callTool({
			name: 'write_note',
			arguments: { path: LINKS, content: 'Go to [[Loading/Long#Target section]].' }
		});
		await client.callTool({
			name: 'write_note',
			arguments: {
				path: SCROLLED,
				content: `# Scrolled\n\n${paragraphs(1, 20)}\n\nNext: [[Loading/Other]]\n\n${paragraphs(21, 60)}`
			}
		});
		await client.callTool({
			name: 'write_note',
			arguments: { path: OTHER, content: '# Other\n\nThe other note.' }
		});
	} finally {
		await client.close();
	}
	await page.setViewportSize({ width: 1280, height: 720 });

	const loading = page.getByTestId('note-loading');
	const title = page.getByTestId('note-title');
	const content = page.getByTestId('note-content');

	await test.step('leaving a scrolled note for a slow one and coming back restores the scroll', async () => {
		await page.goto(`/notes/${SCROLLED}`, { waitUntil: 'networkidle' });
		await page.evaluate(() => window.scrollTo({ top: 900, behavior: 'instant' }));
		const scrolled = await page.evaluate(() => window.scrollY);
		expect(scrolled).toBeGreaterThan(500);

		await slowNavigation(page);
		// A click event on the link follows it without scrolling it into view first.
		await page.getByTestId('note-content').locator('a[href*="Other"]').dispatchEvent('click');
		await expect(loading).toBeVisible();
		await expect(loading).toBeInViewport();
		await expect(loading).toBeHidden();
		await expect(title).toContainText('Other');

		await page.goBack();
		await expect(loading).toBeVisible();
		await expect(loading).toBeHidden();
		await expect(title).toContainText('Scrolled');
		await expect
			.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - scrolled))
			.toBeLessThan(3);
		await fastNavigation(page);
	});

	await test.step('going back to a scrolled note restores the scroll', async () => {
		await page.goto(`/notes/${LONG}`, { waitUntil: 'networkidle' });
		await page.evaluate(() => window.scrollTo({ top: 900, behavior: 'instant' }));
		const scrolled = await page.evaluate(() => window.scrollY);
		expect(scrolled).toBeGreaterThan(500);

		await slowNavigation(page);
		await page.getByTestId('notes-home-place').getByRole('link').click();
		await expect(page.getByRole('heading', { level: 1 })).toContainText('Your notes');

		// The notes home has no note body to cover, and the tab still holds the HTML of this note:
		// it comes into the page at once, with the scroll of its entry restored.
		await page.goBack();
		await expect(title).toContainText('Long');
		await expect
			.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - scrolled))
			.toBeLessThan(3);
		await fastNavigation(page);
	});

	await test.step('a link to a heading of another note reaches the heading', async () => {
		await page.goto(`/notes/${LINKS}`, { waitUntil: 'networkidle' });
		await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));

		await slowNavigation(page);
		await content.getByRole('link', { name: /Target section/ }).click();
		await expect(loading).toBeVisible();
		await expect(loading).toBeHidden();

		const heading = content.getByRole('heading', { name: 'Target section' });
		await expect(heading).toBeVisible();
		await expect(heading).toBeInViewport();
		expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
		await fastNavigation(page);
	});
});
