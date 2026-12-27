import { devices } from '@playwright/test';
import { expect, test, type Page } from './helpers/test';
import { createTokenInUi, signIn } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';

/**
 * The outline of a note (decision 0171): a button in the corner of the note opens the list of its
 * headings, the reader's and, while editing, the editor's; choosing one brings it to the top.
 */

const NOTE = '/notes/Casa/Obras.md';
const TEXT = 'The team went through what is still open.\n\n'.repeat(15);
const content = `---\ntags: [casa]\n---\n# Obras\n\n## Decisions\n\n${TEXT}### Worktop\n\n${TEXT}## Budget\n\n${TEXT}## Dates\n\n${TEXT}`;

const outline = (page: Page) => page.getByTestId('note-outline-list');

const topOf = (page: Page, selector: string) =>
	page
		.locator(selector)
		.first()
		.evaluate((element) => Math.round(element.getBoundingClientRect().top));

test('the outline of a note, while reading and while editing', async ({
	page,
	browser,
	baseURL
}) => {
	await signIn(page, `e2e-outline-${Date.now()}@example.com`);
	const token = await createTokenInUi(page, 'Outline');
	const client = await connectWithToken(new URL('/mcp', baseURL), token);
	await client.callTool({ name: 'write_note', arguments: { path: 'Casa/Obras.md', content } });
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Casa/Curta.md', content: '# Curta\n\nSem secções.' }
	});
	await client.close();

	await test.step('a choice goes to the heading and closes the list', async () => {
		await page.goto(NOTE, { waitUntil: 'networkidle' });
		await page.getByTestId('note-outline').click();
		// The heading the page shows as its title is not in the text, so not in the list.
		await expect(outline(page).getByRole('link')).toHaveText([
			'Decisions',
			'Worktop',
			'Budget',
			'Dates'
		]);
		await outline(page).getByRole('link', { name: 'Budget' }).click();
		await expect(outline(page)).toBeHidden();
		await expect(page).toHaveURL(/#user-content-h-budget$/);
		await expect.poll(() => topOf(page, '#user-content-h-budget')).toBeLessThan(100);
		await expect(page.locator('#user-content-h-budget')).toBeInViewport();
		// The heading takes the focus this once: later links to it scroll as any other.
		await expect(page.locator('#user-content-h-budget')).toBeFocused();
		await page.getByTestId('note-outline').focus();
		await expect(page.locator('#user-content-h-budget')).not.toHaveAttribute('tabindex');
	});

	await test.step('a reload at the end of the note stays there', async () => {
		await page.goto(NOTE, { waitUntil: 'networkidle' });
		await expect(page.getByTestId('note-outline')).toBeVisible();
		const toEnd = () =>
			page.evaluate(() => {
				scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
				return scrollY;
			});
		const end = await toEnd();
		await page.reload({ waitUntil: 'networkidle' });
		await expect(page.getByTestId('note-outline')).toBeVisible();
		await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(end - 2);
	});

	await test.step('the editor has its own', async () => {
		await page.goto(`${NOTE}?edit`, { waitUntil: 'networkidle' });
		await expect(page.locator('.cm-content')).toBeVisible();
		await page.getByTestId('note-outline').click();
		await outline(page).getByRole('button', { name: 'Dates' }).click();
		await expect(outline(page)).toBeHidden();
		const line = '.cm-line:has-text("Dates")';
		await expect(page.locator(line)).toBeInViewport();
		await expect.poll(() => topOf(page, line)).toBeLessThan(110);
	});

	await test.step('a note without sections has no button', async () => {
		await page.goto('/notes/Casa/Curta.md', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('note-content')).toContainText('Sem secções.');
		await expect(page.getByTestId('note-outline')).toHaveCount(0);
	});

	await test.step('on a phone the list fits the screen, above the button', async () => {
		const context = await browser.newContext({
			...devices['Pixel 7'],
			storageState: await page.context().storageState()
		});
		const phone = await context.newPage();
		await phone.goto(new URL(NOTE, baseURL).href, { waitUntil: 'networkidle' });
		// A touch just outside its edge counts: the button is smaller than a finger needs.
		const edge = (await phone.getByTestId('note-outline').boundingBox())!;
		await phone.touchscreen.tap(edge.x - 2, edge.y + edge.height / 2);
		await expect(outline(phone)).toBeVisible();
		const { width } = phone.viewportSize()!;
		const list = (await outline(phone).boundingBox())!;
		const button = (await phone.getByTestId('note-outline').boundingBox())!;
		expect(list.x).toBeGreaterThanOrEqual(0);
		expect(list.x + list.width).toBeLessThanOrEqual(width);
		expect(list.y).toBeGreaterThanOrEqual(0);
		expect(list.y + list.height).toBeLessThanOrEqual(button.y);
		await outline(phone).getByRole('link', { name: 'Worktop' }).tap();
		await expect.poll(() => topOf(phone, '#user-content-h-worktop')).toBeLessThan(100);
		await context.close();
	});
});
