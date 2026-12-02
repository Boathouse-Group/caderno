import { expect, test, type Page } from './helpers/test';
import { createTokenInUi, signIn } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';

/**
 * The history pages and a built-in skill's page render their text in the reader's browser, as
 * the note page does (decision 0151). The server sends the markdown and no HTML; without
 * JavaScript the text shows as plain text.
 */

const PLAN = 'Render/Plan.md';
const FIRST =
	'# Old plan\n\nEnergy $E=mc^2$ and **first** words.\n\n```python\nprint("hi")\n```\n\n![[Render/Other]]';
const SECOND = '---\ntitle: New plan\n---\nThe **second** words.';
const LONG = 'Render/Long.md';
const LONG_CONTENT = `${Array.from({ length: 80 }, (_, i) => `Paragraph ${i} of filler words. `.repeat(12)).join('\n\n')}\n\n## Bottom\n\nThe end.`;

async function writeVersions(page: Page, baseURL: string) {
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'H'));
	try {
		await client.callTool({
			name: 'write_note',
			arguments: { path: 'Render/Other.md', content: 'Other words.' }
		});
		for (const content of [FIRST, SECOND]) {
			await client.callTool({ name: 'write_note', arguments: { path: PLAN, content } });
		}
		await client.callTool({
			name: 'write_note',
			arguments: { path: LONG, content: LONG_CONTENT }
		});
	} finally {
		await client.close();
	}
}

test('a version and a built-in skill render in the browser', async ({ page, browser, baseURL }) => {
	test.setTimeout(120_000);
	await signIn(page, `e2e-history-render-${Date.now()}@example.test`);
	await writeVersions(page, baseURL!);
	const content = page.getByTestId('history-content');

	await test.step('a version renders math and code, and its embed stays a link', async () => {
		const sent = await (await page.request.get(`/history/${PLAN}?v=1`)).text();
		expect(sent).not.toContain('<math');
		expect(sent).not.toContain('Other words.');
		expect(sent).toContain('<noscript>');

		await page.goto(`/history/${PLAN}?v=1`);
		await expect(content.locator('strong')).toHaveText('first');
		await expect(content.locator('math').first()).toBeVisible();
		await expect(content.locator('code.language-python .token').first()).toBeVisible();
		// A page without a note around it reads no other note: the embed is a missing link.
		await expect(content.locator('.note-embed')).toHaveCount(0);
		await expect(content).not.toContainText('Other words.');
		await expect(page.getByTestId('note-loading')).toBeHidden();
		// The version's own title, from its text; the back link names the note as it is now.
		await expect(page.getByTestId('history-version-title')).toHaveText('Old plan');
		await expect(page).toHaveTitle(/Old plan/);
		await expect(page.getByRole('link', { name: 'New plan' })).toBeVisible();
	});

	await test.step('another version replaces the text on screen', async () => {
		await page.getByTestId('history-list').getByRole('link').first().click();
		await expect(content.locator('strong')).toHaveText('second');
		await expect(content.locator('math')).toHaveCount(0);
		await expect(page.getByTestId('history-version-title')).toHaveText('New plan');
	});

	await test.step('a reload and a heading in the address land at their place once the version is in', async () => {
		const long = `/history/${LONG}?v=1`;
		const scrolled = () => page.evaluate(() => scrollY);
		await page.goto(long);
		await expect(content).toContainText('The end.');
		await page.evaluate(() => scrollTo({ top: 700, behavior: 'instant' }));
		await page.reload();
		await expect(content).toContainText('The end.');
		await expect.poll(async () => Math.abs((await scrolled()) - 700)).toBeLessThan(4);

		await page.goto('/notes');
		await page.goto(`${long}#user-content-h-bottom`);
		await expect(content).toContainText('The end.');
		await expect.poll(scrolled).toBeGreaterThan(1500);
	});

	await test.step('without JavaScript a version shows as plain text', async () => {
		const context = await browser.newContext({
			javaScriptEnabled: false,
			ignoreHTTPSErrors: true,
			baseURL,
			storageState: await page.context().storageState()
		});
		try {
			const bare = await context.newPage();
			await bare.goto(`/history/${PLAN}?v=1`);
			const plain = bare.getByTestId('history-content').locator('.note-plain');
			await expect(plain).toBeVisible();
			await expect(plain).toContainText('print("hi")');
			// No render, so the version is titled by the note's file name.
			await expect(bare.getByTestId('history-version-title')).toHaveText('Plan');
		} finally {
			await context.close();
		}
	});

	await test.step('a built-in skill renders in the browser', async () => {
		const sent = await (await page.request.get('/skills/note-conventions')).text();
		expect(sent).not.toMatch(/<h2[^>]*>Folders and names/);
		await page.goto('/skills/note-conventions');
		const skill = page.getByTestId('built-in-skill-content');
		await expect(skill.locator('h2').first()).toHaveText('Folders and names');
		await expect(page.getByTestId('note-loading')).toBeHidden();
	});
});
