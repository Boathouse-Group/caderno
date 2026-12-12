import { expect, test, type Browser, type Page } from './helpers/test';
import { createTokenInUi, signIn } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';

/**
 * The note page renders its note in the reader's browser (decision 0150). The server sends the
 * markdown and the render input, and no HTML. A render past its time limit, or one whose
 * renderer part does not load, shows the note as plain text under the notice. Without
 * JavaScript the note shows as plain text.
 */

const RICH = 'Render/Rich.md';
const EMBEDDED = 'Render/Embedded.md';
const RICH_TEXT =
	'# Rich\n\nEnergy $E=mc^2$ and **bold** words.\n\n```python\nprint("hi")\n```\n\n![[Render/Embedded]]';

async function writeNotes(page: Page, baseURL: string, notes: Record<string, string>) {
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'R'));
	try {
		for (const [path, content] of Object.entries(notes)) {
			await client.callTool({ name: 'write_note', arguments: { path, content } });
		}
	} finally {
		await client.close();
	}
}

/** The note's Edit button. */
function edit(page: Page) {
	return page.getByTestId('note-edit');
}

/** A page with scripts turned off, signed in as the person of `page`. */
async function withoutScripts(browser: Browser, page: Page, baseURL: string) {
	const context = await browser.newContext({
		javaScriptEnabled: false,
		ignoreHTTPSErrors: true,
		baseURL,
		storageState: await page.context().storageState()
	});
	return { context, bare: await context.newPage() };
}

/**
 * The KaTeX chunk of the render worker: `_app/immutable/workers/chunks/math-[hash].js` in the
 * build (`workerChunkNames` in vite.config.ts), its source module in development.
 */
const MATH_CHUNK =
	/\/(_app\/immutable\/workers\/chunks\/math-[\w-]+\.js|src\/lib\/markdown\/browser\/math\.ts)(\?|$)/;

test('a note renders in the browser, and shows as plain text when it cannot', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(180_000);
	await signIn(page, `e2e-note-render-${Date.now()}@example.test`);
	await writeNotes(page, baseURL!, {
		[EMBEDDED]: 'Embedded words.',
		[RICH]: RICH_TEXT,
		'Render/Plain.md': 'Just **plain** words.'
	});
	const content = page.getByTestId('note-content');
	const fallback = content.locator('.note-render-fallback');

	await test.step('math, code and an embed render in the browser', async () => {
		const sent = await (await page.request.get(`/notes/${RICH}`)).text();
		expect(sent).not.toContain('<math');
		expect(sent).not.toContain('class="note-embed"');
		expect(sent).toContain('<noscript>');

		await page.goto(`/notes/${RICH}`);
		await expect(content.locator('strong')).toHaveText('bold');
		await expect(content.locator('math').first()).toBeVisible();
		await expect(content.locator('code.language-python .token').first()).toBeVisible();
		await expect(content.locator('.note-embed')).toContainText('Embedded words.');
		await expect(fallback).toHaveCount(0);
		await expect(page.getByTestId('note-loading')).toBeHidden();
	});

	await test.step('Cancel and Save find the note in place', async () => {
		await edit(page).click();
		await expect(page.locator('.cm-content')).toBeVisible();
		await page.getByRole('button', { name: 'Cancel', exact: true }).click();
		// The HTML stayed in the page while the editor was open.
		await expect(content.locator('math').first()).toBeVisible({ timeout: 1_000 });
		await expect(page.getByTestId('note-loading')).toBeHidden();

		await edit(page).click();
		await page.locator('.cm-content').click();
		await page.keyboard.press('Control+End');
		await page.keyboard.type('\n\nSaved **again**.');
		await page.locator('form[action="?/save"] button[type="submit"]').click();
		await expect(page.locator('article').getByText('Saved.', { exact: true })).toBeVisible();
		// The saved text renders behind the HTML on screen, which never empties.
		await expect(content.locator('math').first()).toBeVisible();
		await expect(content.locator('strong').last()).toHaveText('again');
		await expect(page.getByTestId('note-loading')).toBeHidden();
	});

	await test.step('a renderer part that does not load shows the plain text', async () => {
		await page.context().route(MATH_CHUNK, (route) => route.abort());
		await page.goto(`/notes/${RICH}`);
		await expect(fallback).toBeVisible({ timeout: 40_000 });
		await expect(content.locator('.note-plain')).toContainText('$E=mc^2$');
		await page.context().unroute(MATH_CHUNK);
	});

	await test.step('after a deploy, a part that does not load reloads the page once', async () => {
		// Only a build checks for a newer release: CI runs the built app, a local run `vite dev`.
		if (!process.env.CI) return;
		await page.context().route(MATH_CHUNK, (route) => route.abort());
		// SvelteKit's check finds a newer release than the one the tab runs.
		await page.route(/\/_app\/version\.json/, (route) =>
			route.fulfill({ json: { version: 'a-newer-release' } })
		);
		let loads = 0;
		const count = () => loads++;
		page.on('load', count);
		await page.goto(`/notes/${RICH}`);
		await expect(fallback).toBeVisible({ timeout: 40_000 });
		// The reload did not help either: the page shows the plain text, and reloads no more.
		await expect.poll(() => loads).toBe(2);
		await page.waitForTimeout(1_000);
		expect(loads).toBe(2);
		page.off('load', count);
		await page.unrouteAll({ behavior: 'wait' });
		await page.context().unroute(MATH_CHUNK);
	});

	await test.step('without JavaScript the note shows as plain text', async () => {
		const { context, bare } = await withoutScripts(browser, page, baseURL!);
		try {
			await bare.goto(`/notes/${RICH}`);
			const plain = bare.getByTestId('note-content').locator('.note-plain');
			await expect(plain).toBeVisible();
			await expect(plain).toContainText('print("hi")');
		} finally {
			await context.close();
		}
	});
});

test('a render past the time limit shows the plain text under the notice', async ({
	page,
	baseURL
}) => {
	test.setTimeout(120_000);
	await signIn(page, `e2e-note-render-slow-${Date.now()}@example.test`);
	await writeNotes(page, baseURL!, { 'Render/Slow.md': 'Some **slow** words.' });
	// The render worker takes the job and works on it without end: it says it works and never
	// answers, so only the page's time limit ends the render.
	await page.addInitScript(() => {
		const Base = window.Worker;
		window.Worker = class extends Base {
			#render: boolean;
			constructor(url: string | URL, options?: WorkerOptions) {
				super(url, options);
				this.#render = options?.name === 'note-render';
			}
			postMessage(message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
				const id = (message as { id?: number } | null)?.id;
				if (!this.#render || typeof id !== 'number') {
					if (Array.isArray(options)) super.postMessage(message, options);
					else super.postMessage(message, options);
					return;
				}
				this.dispatchEvent(new MessageEvent('message', { data: { id, type: 'working' } }));
			}
		};
	});

	await page.goto('/notes/Render/Slow.md');
	const content = page.getByTestId('note-content');
	await expect(page.getByTestId('note-loading')).toBeVisible();
	// On a first load the loading state covers the note's body only: the header stays usable.
	await expect(page.getByTestId('note-title')).toBeVisible();
	await expect(edit(page)).toBeEnabled();
	const fallback = content.locator('.note-render-fallback');
	await expect(fallback).toHaveText(
		'This note could not be formatted, so it shows as plain text.',
		{
			timeout: 30_000
		}
	);
	await expect(content.locator('.note-plain')).toHaveText('Some **slow** words.');
	await expect(content.locator('strong')).toHaveCount(0);
	await expect(page.getByTestId('note-loading')).toBeHidden();
});

test('a navigation to a note shows its header at once and covers only the bodies', async ({
	page,
	baseURL
}) => {
	test.setTimeout(120_000);
	await signIn(page, `e2e-note-cover-${Date.now()}@example.test`);
	await writeNotes(page, baseURL!, {
		'Cover/Alpha.md': 'Alpha body words. Go to [[Cover/Beta]].',
		'Cover/Beta.md': 'Beta body words.'
	});
	// The render of Beta never ends, so its loading state stays up after its page data arrives.
	await page.addInitScript(() => {
		const Base = window.Worker;
		window.Worker = class extends Base {
			#render: boolean;
			constructor(url: string | URL, options?: WorkerOptions) {
				super(url, options);
				this.#render = options?.name === 'note-render';
			}
			postMessage(message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
				const id = (message as { id?: number } | null)?.id;
				if (
					this.#render &&
					typeof id === 'number' &&
					JSON.stringify(message).includes('Beta body')
				) {
					this.dispatchEvent(new MessageEvent('message', { data: { id, type: 'working' } }));
					return;
				}
				if (Array.isArray(options)) super.postMessage(message, options);
				else super.postMessage(message, options);
			}
		};
	});
	const content = page.getByTestId('note-content');
	const loading = page.getByTestId('note-loading');
	const title = page.getByTestId('note-title');

	await page.goto('/notes/Cover/Alpha.md');
	await expect(content).toContainText('Alpha body words.');
	await expect(loading).toBeHidden();

	await test.step('while the page data is held, the body on screen gives way to the loading state', async () => {
		await page.route(/__data\.json/, async (route) => {
			await new Promise((done) => setTimeout(done, 1500));
			await route.continue();
		});
		await content.getByRole('link', { name: 'Beta' }).dispatchEvent('click');
		await expect(loading).toBeVisible();
		// The header of the note on screen stays, and its body is out of sight.
		await expect(title).toContainText('Alpha');
		await expect(page.getByText('Alpha body words.')).toBeHidden();
	});

	await test.step('the new header shows as soon as its data arrives, over a covered body', async () => {
		await expect(title).toContainText('Beta');
		await expect(edit(page)).toBeEnabled();
		await expect(loading).toBeVisible();
		await expect(page.getByText('Alpha body words.')).toBeHidden();
		await page.unrouteAll({ behavior: 'wait' });
	});
});

test('Back returns to the scroll of its entry, also after a link to a heading in the note', async ({
	page,
	baseURL
}) => {
	test.setTimeout(120_000);
	await signIn(page, `e2e-note-back-${Date.now()}@example.test`);
	const filler = (count: number) =>
		Array.from({ length: count }, (_, i) => `Paragraph ${i} of filler words. `.repeat(12)).join(
			'\n\n'
		);
	await writeNotes(page, baseURL!, {
		'Back/Alpha.md': `Go to [[Back/Beta]].\n\n${filler(40)}\n\nJump to [[#Bottom]].\n\n${filler(60)}\n\n## Bottom\n\nThe end.`,
		'Back/Beta.md': 'Beta body words.'
	});
	const content = page.getByTestId('note-content');
	const scrolled = () => page.evaluate(() => scrollY);
	const jump = (top: number) => page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), top);
	const apart = (from: number) => async () => Math.abs((await scrolled()) - from);

	await page.goto('/notes/Back/Alpha.md');
	await expect(content).toContainText('The end.');
	await jump(400);
	await content.getByRole('link', { name: 'Beta' }).dispatchEvent('click');
	await expect(content).toContainText('Beta body words.');

	await test.step('Back returns to where the note was left', async () => {
		await page.goBack();
		await expect(content).toContainText('The end.');
		await expect.poll(apart(400)).toBeLessThan(4);
	});

	await test.step('Back after a link to a heading in the note returns to where that link was', async () => {
		const link = content.getByRole('link', { name: 'Bottom' });
		await link.scrollIntoViewIfNeeded();
		const before = await scrolled();
		expect(before).toBeGreaterThan(400);
		// SvelteKit records the new entry in its own `hashchange` listener, which runs before this
		// one. A Back that comes earlier does not restore the scroll (#132).
		const recorded = await page.evaluateHandle(() => ({
			done: new Promise<void>((resolve) =>
				addEventListener('hashchange', () => resolve(), { once: true })
			)
		}));
		await link.click();
		await recorded.evaluate(({ done }) => done);
		await expect.poll(apart(before)).toBeGreaterThan(400);
		await page.goBack();
		await expect.poll(apart(before)).toBeLessThan(4);
	});
});
