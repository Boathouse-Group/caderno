import { expect, test, type Browser, type Locator, type Page } from './helpers/test';
import { axeFindings, describeFindings } from './helpers/axe';
import { createTokenInUi, signIn } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';

/**
 * The notebook view (decision 0063): the note, a folder, search, the recycle bin and "Shared
 * with me" are pages of one view, with the sidebar on every one, at the addresses they always
 * had, with and without scripts. From 1024 px the sidebar collapses from a button or Ctrl+\,
 * and stays as it was left. The note's actions sit under its title, whatever its length.
 */

const SHORT = 'Casa/Obras.md';
const LONG =
	'Casa/Um título de nota bastante comprido para ver que as ações ficam sempre por baixo dele.md';
const NOTE = '/notes/Casa/Obras.md';

/** The pages of the view, at their addresses, with what each one shows. */
const PAGES = [
	{ path: '/notes', heading: 'Your notes' },
	{ path: NOTE, heading: 'Obras' },
	{ path: '/folder/Casa', heading: 'Casa' },
	{ path: '/search?q=obras', heading: 'Search' },
	{ path: '/trash', heading: 'Recycle bin' },
	{ path: '/shared', heading: 'Shared with me' }
] as const;

async function expectSidebar(page: Page) {
	await expect(page.getByTestId('notes-card')).toBeVisible();
	await expect(page.getByRole('navigation', { name: 'Notes and folders' })).toBeVisible();
	await expect(page.getByTestId('new-note')).toBeVisible();
}

/** A page with scripts turned off, signed in as the person of `page`. */
async function withoutScripts(
	browser: Browser,
	page: Page,
	baseURL: string,
	viewport = { width: 1440, height: 900 }
) {
	const context = await browser.newContext({
		javaScriptEnabled: false,
		ignoreHTTPSErrors: true,
		baseURL,
		viewport,
		storageState: await page.context().storageState()
	});
	return { context, bare: await context.newPage() };
}

test('search, the recycle bin, shared and folders are pages of the notes view', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(180_000);
	await signIn(page, `e2e-notebook-view-${Date.now()}@example.test`);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'V'));
	await client.callTool({ name: 'write_note', arguments: { path: SHORT, content: 'Obras.' } });
	await client.close();
	await page.setViewportSize({ width: 1440, height: 900 });

	// Axe on each of these pages at 1440 and 390 px: accessibility-signed-in.e2e.ts.
	await test.step('every page keeps its address and has the sidebar', async () => {
		for (const { path, heading } of PAGES) {
			const response = await page.goto(path);
			expect(response?.status(), path).toBe(200);
			expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(path);
			await expect(page.getByRole('heading', { level: 1 })).toContainText(heading);
			await expectSidebar(page);
			// The header marks Notes as the current section on all of them.
			await expect(
				page.getByTestId('site-header').getByRole('link', { name: 'Notes' })
			).toHaveAttribute('aria-current', 'page');
		}
	});

	await test.step('the sidebar marks the page on screen', async () => {
		await page.goto('/trash', { waitUntil: 'networkidle' });
		const nav = page.getByRole('navigation', { name: 'Notes and folders' });
		await expect(nav.getByRole('link', { name: 'Recycle bin' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await page.goto('/shared', { waitUntil: 'networkidle' });
		await expect(nav.getByRole('link', { name: 'Shared with me' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await page.goto('/folder/Casa', { waitUntil: 'networkidle' });
		await expect(nav.getByRole('link', { name: 'Open the folder Casa' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		// The folder on screen is open in the tree, its notes in view.
		await expect(nav.getByRole('link', { name: 'Obras' })).toBeVisible();
		// The sidebar stays mounted from one page to the next: moving inside the view keeps it.
		await nav.evaluate((el) => el.setAttribute('data-kept', 'yes'));
		await nav.getByRole('link', { name: 'Recycle bin' }).click();
		await expect(page).toHaveURL(/\/trash$/);
		await expect(nav).toHaveAttribute('data-kept', 'yes');
	});

	await test.step('without scripts: the same pages, and the sidebar search works', async () => {
		const { context, bare } = await withoutScripts(browser, page, baseURL!);
		for (const { path, heading } of PAGES) {
			await bare.goto(path);
			await expect(bare.getByRole('heading', { level: 1 })).toContainText(heading);
			await expect(bare.getByTestId('notes-card')).toBeVisible();
		}
		await bare.goto(NOTE);
		// The sort button needs scripts, so the search has the whole row, as wide as the list.
		for (const sort of await bare.getByTestId('notes-sort').all()) await expect(sort).toBeHidden();
		const searchBox = (await bare.getByTestId('notes-search-wide').boundingBox())!;
		const homeBox = (await bare.getByTestId('notes-home').boundingBox())!;
		expect([searchBox.x, searchBox.width]).toEqual([homeBox.x, homeBox.width]);
		const field = bare.getByTestId('notes-search-wide').getByRole('searchbox');
		await field.fill('obras');
		await field.press('Enter');
		await expect(bare).toHaveURL(/\/search\?q=obras$/);
		await expect(bare.getByTestId('search-results')).toContainText('Obras');
		await expect(bare.getByTestId('notes-card')).toBeVisible();
		await context.close();
	});

	await test.step('on a phone the panel stays behind its button on every page', async () => {
		await page.setViewportSize({ width: 390, height: 844 });
		for (const path of ['/search?q=obras', '/trash', '/shared', '/folder/Casa']) {
			await page.goto(path, { waitUntil: 'networkidle' });
			await expect(page.getByTestId('notes-list-toggle')).toBeVisible();
			await expect(page.getByTestId('notes-card')).toBeHidden();
			await expect(page.getByTestId('sidebar-toggle')).toBeHidden();
		}
	});
});

test('the sidebar collapses and reopens, by button and by shortcut', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(180_000);
	await signIn(page, `e2e-sidebar-${Date.now()}@example.test`);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'C'));
	await client.callTool({ name: 'write_note', arguments: { path: SHORT, content: 'Obras.' } });
	await client.close();
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto(NOTE, { waitUntil: 'networkidle' });

	const toggle = page.getByTestId('sidebar-toggle');
	const panel = page.locator('#notes-panel');
	const content = page.getByTestId('note-title');
	const stored = () => page.evaluate(() => localStorage.getItem('notes-sidebar'));

	await test.step('the button: named, with its shortcut, and the content gets wider', async () => {
		await expect(toggle).toHaveAccessibleName('Hide the sidebar');
		await expect(toggle).toHaveAttribute('aria-expanded', 'true');
		await expect(toggle).toHaveAttribute('aria-controls', 'notes-panel');
		await expect(toggle).toHaveAttribute('aria-keyshortcuts', 'Control+\\');
		await toggle.hover();
		const tip = page.getByRole('tooltip');
		await expect(tip).toContainText('Hide the sidebar');
		await expect(tip).toContainText('Ctrl+\\');
		await page.screenshot({ path: test.info().outputPath('sidebar-open-1280.png') });
		const before = (await content.boundingBox())!;

		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-expanded', 'false');
		await expect(toggle).toHaveAccessibleName('Show the sidebar');
		await expect(panel).toBeHidden();
		await expect(toggle).toBeFocused();
		await expect(page.getByTestId('notebook')).toHaveAttribute('data-sidebar', 'collapsed');
		// Polled: in development the stylesheet can still be arriving from the server.
		await expect.poll(async () => (await content.boundingBox())!.x).toBeLessThan(before.x - 200);
		await page.screenshot({ path: test.info().outputPath('sidebar-collapsed-1280.png') });
		expect(await stored()).toBe('collapsed');
		expect(describeFindings(await axeFindings(page, 'sidebar collapsed'))).toBe('');
	});

	await test.step('after a reload the first HTML is already collapsed', async () => {
		const html = await (await page.request.get(NOTE)).text();
		expect(html).toContain('data-sidebar="collapsed"');
		await page.reload({ waitUntil: 'networkidle' });
		await expect(panel).toBeHidden();
		await expect(toggle).toHaveAttribute('aria-expanded', 'false');
	});

	await test.step('the shortcut reopens it and leaves the focus on the button', async () => {
		await page.locator('body').click({ position: { x: 5, y: 400 } });
		await page.keyboard.press('Control+Backslash');
		await expect(panel).toBeVisible();
		await expect(toggle).toHaveAttribute('aria-expanded', 'true');
		await expect(toggle).toBeFocused();
		expect(await stored()).toBe('open');

		// From a link inside the sidebar, which goes away: the focus moves to the button.
		const link = page.getByRole('navigation', { name: 'Notes and folders' }).getByRole('link', {
			name: 'Obras'
		});
		await link.focus();
		await page.keyboard.press('Control+Backslash');
		await expect(panel).toBeHidden();
		await expect(toggle).toBeFocused();
		await page.keyboard.press('Control+Backslash');
		await expect(panel).toBeVisible();
	});

	await test.step('never while typing in a field or the editor', async () => {
		const search = page.getByTestId('notes-search-wide').getByRole('searchbox');
		await search.focus();
		await page.keyboard.press('Control+Backslash');
		await expect(panel).toBeVisible();
		await expect(search).toBeFocused();

		await page.getByTestId('note-edit').click();
		const editor = page.getByRole('textbox', { name: 'Note text' });
		await expect(editor).toBeFocused();
		await page.keyboard.press('Control+Backslash');
		await expect(panel).toBeVisible();
		await expect(editor).toBeFocused();
		await page.getByRole('button', { name: 'Cancel' }).click();

		// Nor while a dialog is open: the page behind it is out of reach.
		await page.getByTestId('new-note').click();
		await expect(page.getByRole('dialog', { name: 'New note' })).toBeVisible();
		await page
			.getByRole('dialog', { name: 'New note' })
			.getByRole('button', { name: 'Close' })
			.focus();
		await page.keyboard.press('Control+Backslash');
		await expect(panel).toBeVisible();
		await page.keyboard.press('Escape');
	});

	// The project runs with reduced motion, where every step above changes at once.
	await test.step('with motion: it moves only after a toggle, and its state changes at once', async () => {
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		await page.goto(NOTE, { waitUntil: 'networkidle' });
		const notebook = page.getByTestId('notebook');
		await expect(notebook).not.toHaveAttribute('data-sidebar-motion');
		await expect(panel).toHaveCSS('transition-duration', '0s');

		await toggle.click();
		await expect(notebook).toHaveAttribute('data-sidebar-motion', '');
		// The columns change at once; only the panel's transform and opacity move.
		await expect(notebook).toHaveCSS('transition-duration', '0s');
		await expect(panel).toHaveCSS('transition-property', 'transform, opacity, display');
		await expect(panel).toHaveCSS('transition-duration', '0.3s');
		// While the panel still slides, it is already out of reach and the button tells the new state.
		await expect(panel).toHaveAttribute('inert');
		await expect(toggle).toHaveAttribute('aria-expanded', 'false');
		await expect(toggle).toBeFocused();
		await expect(panel).toBeHidden();
		// At the end it leaves the layout: the sidebar is only its button.
		await expect
			.poll(async () => (await page.getByTestId('notes-aside').boundingBox())!.height)
			.toBe(40);

		await page.keyboard.press('Control+Backslash');
		await expect(panel).not.toHaveAttribute('inert');
		await expect(toggle).toHaveAttribute('aria-expanded', 'true');
		await expect(toggle).toBeFocused();
		await expect(panel).toBeVisible();
		await page.emulateMedia({ reducedMotion: 'reduce' });
	});

	await test.step('without scripts, the button still collapses and reopens it', async () => {
		const { context, bare } = await withoutScripts(browser, page, baseURL!);
		await bare.goto(NOTE);
		const bareToggle = bare.getByTestId('sidebar-toggle');
		await expect(bareToggle).toHaveAttribute('aria-expanded', 'true');
		await bareToggle.click();
		await expect(bare).toHaveURL(new RegExp(`${NOTE}$`));
		await expect(bare.locator('#notes-panel')).toBeHidden();
		await bare.getByTestId('sidebar-toggle').click();
		await expect(bare.locator('#notes-panel')).toBeVisible();
		await context.close();
	});

	await test.step('on a phone the shortcut does nothing and the panel keeps its button', async () => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto(NOTE, { waitUntil: 'networkidle' });
		await expect(toggle).toBeHidden();
		await page.keyboard.press('Control+Backslash');
		await expect(panel).toBeHidden();
		await page.getByTestId('notes-list-toggle').click();
		await expect(panel).toBeVisible();
	});
});

const SENTENCE = 'Uma frase corrida com palavras comuns para ver quantas letras cabem numa linha. ';
const READING = [
	'---',
	'cidade: Lisboa',
	'estado: em análise',
	'---',
	'# Leitura',
	'',
	SENTENCE.repeat(12).trim(),
	'',
	'- Um ponto da lista com algumas palavras.',
	'- Outro ponto.',
	'',
	'> Uma citação curta.',
	'',
	'| Local | Notas |',
	'| --- | --- |',
	'| Lisboa | Perto do rio |',
	'',
	'```',
	'const a = 1;',
	'```',
	'',
	'```mermaid',
	'graph LR',
	'  A[Ideia inicial] --> B[Planear as obras]',
	'  B --> C[Pedir orçamentos]',
	'  C --> D[Escolher a empresa]',
	'  D --> E[Começar as obras]',
	'```',
	'',
	// Eight columns of words that cannot wrap: wider than the note column at every width. The last
	// one links to another site: its words for screen readers must not widen the page.
	`| ${Array.from({ length: 8 }, (_, i) => `Coluna${i + 1}`).join(' | ')} |`,
	`| ${Array.from({ length: 8 }, () => '---').join(' | ')} |`,
	`| ${Array.from({ length: 7 }, (_, i) => `ReferenciaMuitoCompridaSemEspacos${i + 1}`).join(' | ')} | [ReferenciaMuitoCompridaSemEspacos8](https://shop.example.test) |`,
	''
].join('\n');

/** The blocks of a note that must all end at the column's right edge. */
const BLOCKS = {
	header: 'article > header',
	properties: '[data-testid="note-properties"]',
	text: '[data-testid="note-content"]',
	paragraph: '[data-testid="note-content"] > p',
	list: '[data-testid="note-content"] > ul',
	quote: '[data-testid="note-content"] > blockquote',
	// The first table is narrow: its box and the table itself, rows and all, fill the column.
	'table box': '[data-testid="note-content"] > .table-scroll',
	table: '[data-testid="note-content"] > .table-scroll > table',
	'table row': '[data-testid="note-content"] > .table-scroll > table tr',
	code: '[data-testid="note-content"] > pre'
} as const;

/** The second table of `READING` is wider than the column: it scrolls inside its box. */
async function expectWideTable(page: Page) {
	const text = page.getByTestId('note-content');
	const box = text.locator('.table-scroll').nth(1);
	const hint = text.locator('.table-hint');
	const sizes = await box.evaluate((b) => ({
		scroll: b.scrollWidth,
		client: b.clientWidth,
		column: b.parentElement!.clientWidth
	}));
	expect(sizes.scroll).toBeGreaterThan(sizes.client);
	expect(Math.abs(sizes.client - sizes.column)).toBeLessThanOrEqual(1);
	await expect(box).toHaveAttribute('tabindex', '0');
	await expect(hint).toBeVisible();
	await expect(hint).toHaveText(
		'This table is wider than the page: scroll sideways to see all of it.'
	);
	await expect(box).toHaveAttribute('aria-describedby', (await hint.getAttribute('id'))!);
	// The page itself never scrolls sideways.
	expect(
		await page.evaluate(
			() =>
				document.documentElement.scrollWidth <=
				document.documentElement.getBoundingClientRect().width
		)
	).toBe(true);
	// A keyboard scrolls the box.
	await box.evaluate((b) => (b.scrollLeft = 0));
	await box.focus();
	await page.keyboard.press('ArrowRight');
	await expect.poll(() => box.evaluate((b) => b.scrollLeft)).toBeGreaterThan(0);
}

interface Edge {
	name: string;
	left: number;
	right: number;
	width: number;
}

/**
 * The note column (the article's box) and the box of each block, with `extra` ones too. `own`
 * replaces the note's blocks, for a page that shows the note as plain text.
 */
async function edges(
	page: Page,
	extra: Record<string, string> = {},
	own: Record<string, string> = BLOCKS
) {
	return page.evaluate(
		(selectors) => {
			const edge = (name: string, selector: string): Edge => {
				const box = document.querySelector(selector)!.getBoundingClientRect();
				return { name, left: box.left, right: box.right, width: box.width };
			};
			return {
				column: edge('article', 'article'),
				blocks: Object.entries(selectors).map(([name, selector]) => edge(name, selector))
			};
		},
		{ ...own, ...extra }
	);
}

/** Every block starts and ends where the note column does, within 1 px. */
function expectFlush({ column, blocks }: { column: Edge; blocks: Edge[] }) {
	for (const block of blocks) {
		expect(Math.abs(block.left - column.left), `${block.name} left`).toBeLessThanOrEqual(1);
		expect(Math.abs(block.right - column.right), `${block.name} right`).toBeLessThanOrEqual(1);
		expect(Math.abs(block.width - column.width), `${block.name} width`).toBeLessThanOrEqual(1);
	}
}

test('every block of a note takes the column, and collapsing the sidebar gives it the room', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(180_000);
	await signIn(page, `e2e-sidebar-width-${Date.now()}@example.test`);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'W'));
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Casa/Leitura.md', content: READING }
	});
	await client.close();
	const viewport = { width: 1418, height: 900 };
	await page.setViewportSize(viewport);
	await page.goto('/notes/Casa/Leitura.md', { waitUntil: 'networkidle' });

	const text = page.getByTestId('note-content');
	const diagram = text.locator('.mermaid-diagram');
	const hint = text.locator('.diagram-hint');
	const aside = page.getByTestId('notes-aside');
	const toggle = page.getByTestId('sidebar-toggle');
	const width = async (locator: Locator) => (await locator.boundingBox())!.width;
	const withDiagram = { diagram: '[data-testid="note-content"] > .mermaid-diagram' };

	await expect(diagram.locator('svg')).toBeVisible();
	const diagramWidth = await diagram
		.locator('svg')
		.evaluate((s) => Number.parseFloat(s.style.width));

	let open = 0;
	let sidebar = 0;
	await test.step('open: every block takes the column, and the diagram scrolls', async () => {
		const measured = await edges(page, withDiagram);
		expectFlush(measured);
		open = measured.column.width;
		sidebar = await width(aside);
		// The diagram is wider than the open column and fits the collapsed one.
		expect(diagramWidth).toBeGreaterThan(open - 42);
		expect(diagramWidth).toBeLessThan(open + sidebar - 40 - 42);
		await expect(hint).toBeVisible();
		await expect(diagram).toHaveAttribute('tabindex', '0');
		await expectWideTable(page);
		await page.screenshot({ path: test.info().outputPath('width-open-1418.png') });
	});

	let collapsed = 0;
	await test.step('collapsed: the column gains the sidebar, every block with it', async () => {
		await toggle.click();
		await expect(page.getByTestId('notebook')).toHaveAttribute('data-sidebar', 'collapsed');
		// Polled: in development the stylesheet can still be arriving from the server.
		await expect.poll(async () => (await edges(page)).column.width).toBeGreaterThan(open);
		const measured = await edges(page, withDiagram);
		expectFlush(measured);
		collapsed = measured.column.width;
		// All the room the sidebar freed: its width less the 40 px button that stays.
		expect(Math.abs(collapsed - open - (sidebar - (await width(aside))))).toBeLessThanOrEqual(1);
		await expect(hint).toBeHidden();
		await expect(diagram).not.toHaveAttribute('tabindex', '0');
		await expect(diagram).not.toHaveAttribute('data-wide');
		expect(await diagram.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
		await expectWideTable(page);
		await page.screenshot({ path: test.info().outputPath('width-collapsed-1418.png') });
		expect(describeFindings(await axeFindings(page, 'collapsed note'))).toBe('');
	});

	await test.step('without scripts the first HTML already has the wider column', async () => {
		const { context, bare } = await withoutScripts(browser, page, baseURL!, viewport);
		await bare.goto('/notes/Casa/Leitura.md');
		await expect(bare.getByTestId('notebook')).toHaveAttribute('data-sidebar', 'collapsed');
		// The note shows as plain text there (decision 0150): its one block takes the column.
		const measured = await edges(bare, {}, { plain: '[data-testid="note-content"] .note-plain' });
		expectFlush(measured);
		expect(Math.abs(measured.column.width - collapsed)).toBeLessThanOrEqual(1);
		await context.close();
	});

	await test.step('reopened: the open column and the hint come back', async () => {
		await toggle.click();
		await expect(page.getByTestId('notebook')).toHaveAttribute('data-sidebar', 'open');
		await expect.poll(async () => (await edges(page)).column.width).toBe(open);
		expectFlush(await edges(page, withDiagram));
		await expect(hint).toBeVisible();
		await expect(diagram).toHaveAttribute('tabindex', '0');
	});

	await test.step('on a very wide screen the note stays within the 1280 px page', async () => {
		await toggle.click();
		await expect(page.getByTestId('notebook')).toHaveAttribute('data-sidebar', 'collapsed');
		await page.setViewportSize({ width: 2560, height: 1200 });
		// The same column as at 1418 px: the page stops at 1280 px, so the lines stop growing.
		await expect.poll(async () => (await edges(page)).column.width).toBe(collapsed);
		const page1280 = (await page.getByTestId('notebook').boundingBox())!;
		expect(page1280.width).toBe(1280);
		const measured = await edges(page, withDiagram);
		expectFlush(measured);
		expect(measured.column.right).toBeLessThanOrEqual(page1280.x + page1280.width);
	});

	await test.step('a window narrower than the diagram brings the hint back', async () => {
		await page.setViewportSize({ width: 1024, height: 900 });
		await expect(hint).toBeVisible();
	});

	await test.step('on a phone the text keeps its 715 px cap, inside the column', async () => {
		await page.setViewportSize({ width: 390, height: 844 });
		await expect(text).toHaveCSS('max-width', '715px');
		// The layout settles after the resize; measure until it has.
		await expect
			.poll(async () => Math.abs((await width(text)) - (await edges(page)).column.width))
			.toBeLessThanOrEqual(1);
		// A narrow table fills the text column there too, and the wide one still scrolls in its box.
		const narrow = text.locator('.table-scroll > table').first();
		await expect
			.poll(async () => Math.abs((await width(narrow)) - (await width(text))))
			.toBeLessThanOrEqual(1);
		await expectWideTable(page);
	});
});

test('the note actions sit under the title, short or long', async ({ page, baseURL }) => {
	await signIn(page, `e2e-title-actions-${Date.now()}@example.test`);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'A'));
	for (const path of [SHORT, LONG]) {
		await client.callTool({ name: 'write_note', arguments: { path, content: 'Texto.' } });
	}
	await client.close();

	for (const width of [1440, 390]) {
		await page.setViewportSize({ width, height: width > 600 ? 900 : 844 });
		for (const path of [SHORT, LONG]) {
			await page.goto(`/notes/${path.split('/').map(encodeURIComponent).join('/')}`, {
				waitUntil: 'networkidle'
			});
			const title = (await page.getByTestId('note-title').boundingBox())!;
			const actions = (await page.getByTestId('note-actions').boundingBox())!;
			// On its own line below the title, starting where the title starts.
			expect(actions.y, `${path} at ${width}`).toBeGreaterThanOrEqual(title.y + title.height);
			expect(Math.abs(actions.x - title.x), `${path} at ${width}`).toBeLessThan(2);
			const name = path === SHORT ? 'short' : 'long';
			await page.screenshot({ path: test.info().outputPath(`title-${name}-${width}.png`) });
		}
	}
	expect(describeFindings(await axeFindings(page, 'long title at 390'))).toBe('');
});

test('the text of a note gets bigger and smaller while reading', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(180_000);
	await signIn(page, `e2e-note-size-${Date.now()}@example.test`);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'T'));
	await client.callTool({
		name: 'write_note',
		arguments: { path: SHORT, content: 'Obras.\n\n## Orçamento\n\nTexto.' }
	});
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto(NOTE, { waitUntil: 'networkidle' });

	const content = page.getByTestId('note-content');
	const heading = content.getByRole('heading', { name: 'Orçamento' });
	const smaller = page.getByTestId('note-size-smaller');
	const bigger = page.getByTestId('note-size-bigger');
	const reset = page.getByTestId('note-size-reset');
	const status = page.getByTestId('note-size-status');

	await test.step('15 px by default, the buttons named, reset unavailable', async () => {
		await expect(page.getByRole('group', { name: 'Text size' })).toBeVisible();
		await expect(content).toHaveCSS('font-size', '15px');
		await expect(heading).toHaveCSS('font-size', '22.5px');
		await expect(smaller).toHaveAccessibleName('Smaller text');
		await expect(bigger).toHaveAccessibleName('Bigger text');
		await expect(reset).toHaveAccessibleName('Default text size');
		await expect(reset).toHaveAttribute('aria-disabled', 'true');
		await expect(status).toHaveText('Text at 100%');
		await expect(status).toHaveAttribute('role', 'status');
	});

	await test.step('bigger up to 19 px, the headings with it, the focus kept', async () => {
		await bigger.click();
		await expect(content).toHaveCSS('font-size', '17px');
		await expect(status).toHaveText('Text at 113%');
		await bigger.click();
		await expect(content).toHaveCSS('font-size', '19px');
		await expect(heading).toHaveCSS('font-size', '28.5px');
		await expect(bigger).toHaveAttribute('aria-disabled', 'true');
		// Playwright waits for an aria-disabled button to turn enabled; a person can still press it.
		await bigger.click({ force: true });
		await expect(content).toHaveCSS('font-size', '19px');
		await expect(bigger).toBeFocused();
		expect(describeFindings(await axeFindings(page, 'note text at 19 px'))).toBe('');
	});

	await test.step('a refresh of the tree keeps the size chosen in place', async () => {
		// Another note changes the tree only, so the layout's data reloads and the page's does not.
		await client.callTool({
			name: 'write_note',
			arguments: { path: 'Casa/Janelas.md', content: 'Janelas.' }
		});
		await client.close();
		await page.evaluate(() => window.dispatchEvent(new Event('focus')));
		await expect(
			page.getByRole('navigation', { name: 'Notes and folders' }).getByText('Janelas')
		).toBeVisible();
		await expect(content).toHaveCSS('font-size', '19px');
		await expect(status).toHaveText('Text at 127%');
	});

	await test.step('after a reload the first HTML already has the size, and the editor does not', async () => {
		const html = await (await page.request.get(NOTE)).text();
		expect(html).toContain('data-note-size="19"');
		await page.reload({ waitUntil: 'networkidle' });
		await expect(content).toHaveCSS('font-size', '19px');
		await page.getByTestId('note-edit').click();
		// Polled: CodeMirror's theme can land a moment after its content element.
		await expect(page.getByRole('textbox', { name: 'Note text' })).toHaveCSS('font-size', '19px');
		await page.getByRole('button', { name: 'Cancel' }).click();
	});

	await test.step('a built-in skill and a version read at the same size', async () => {
		await page.goto('/skills/note-conventions', { waitUntil: 'networkidle' });
		const skill = page.getByTestId('built-in-skill').locator('.prose-note');
		await expect(skill).toHaveCSS('font-size', '19px');
		await expect(page.getByTestId('note-size-bigger')).toHaveAttribute('aria-disabled', 'true');
		await page.getByTestId('note-size-smaller').click();
		await expect(skill).toHaveCSS('font-size', '17px');
		await page.goto(`/history/${SHORT}`, { waitUntil: 'networkidle' });
		await expect(page.getByTestId('history-content')).toHaveCSS('font-size', '17px');
		await expect(page.getByTestId('note-size')).toHaveCount(0);
		await page.goto(NOTE, { waitUntil: 'networkidle' });
		await expect(content).toHaveCSS('font-size', '17px');
	});

	await test.step('smaller down to 13 px, and reset back to 15 px', async () => {
		// The last two presses are at the end, where the button is aria-disabled.
		for (let i = 0; i < 4; i++) await smaller.click({ force: true });
		await expect(content).toHaveCSS('font-size', '13px');
		await expect(status).toHaveText('Text at 87%');
		await expect(smaller).toHaveAttribute('aria-disabled', 'true');
		await reset.click();
		await expect(content).toHaveCSS('font-size', '15px');
		await expect(status).toHaveText('Text at 100%');
	});

	await test.step('without scripts, the buttons still change it', async () => {
		const { context, bare } = await withoutScripts(browser, page, baseURL!);
		await bare.goto(NOTE);
		const bareContent = bare.getByTestId('note-content');
		await expect(bareContent).toHaveCSS('font-size', '15px');
		await bare.getByTestId('note-size-bigger').click();
		await expect(bare).toHaveURL(new RegExp(`${NOTE}$`));
		await expect(bareContent).toHaveCSS('font-size', '17px');
		await bare.getByTestId('note-size-bigger').click();
		await expect(bareContent).toHaveCSS('font-size', '19px');
		await bare.getByTestId('note-size-bigger').click({ force: true });
		await expect(bare).toHaveURL(new RegExp(`${NOTE}$`));
		await expect(bareContent).toHaveCSS('font-size', '19px');
		await bare.getByTestId('note-size-reset').click();
		await expect(bareContent).toHaveCSS('font-size', '15px');
		await context.close();
	});

	await test.step('on a phone the size buttons keep 44 px targets', async () => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto(NOTE, { waitUntil: 'networkidle' });
		for (const button of [smaller, bigger, reset]) {
			const box = (await button.boundingBox())!;
			expect(box.width).toBeGreaterThanOrEqual(44);
			expect(box.height).toBeGreaterThanOrEqual(44);
		}
	});
});
