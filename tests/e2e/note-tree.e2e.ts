import { expect, test, type Locator, type Page } from './helpers/test';
import { axeFindings, describeFindings } from './helpers/axe';
import { createTokenInUi, deleteDemoFolder, signIn } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';

/**
 * The folders of the notes tree behave the same at every level: the arrow of a folder turns
 * when that folder opens, and only then, and screen readers hear the same open or closed state.
 */

/** The folder's own summary row, found by its name. */
function folderRow(page: Page, name: string): Locator {
	return page
		.getByRole('navigation', { name: 'Notes and folders' })
		.locator('summary', { hasText: name });
}

/** The arrow of a folder's row: turned 90 degrees when the folder is open, not turned when closed. */
async function expectArrow(row: Locator, open: boolean): Promise<void> {
	await expect(row.locator('svg').first()).toHaveCSS('rotate', open ? '90deg' : 'none');
}

/**
 * What Chrome tells screen readers about each folder row: its name and whether it is expanded.
 * The accessibility tree, since a summary carries its state natively, not as an attribute.
 */
async function announced(page: Page): Promise<Record<string, boolean | undefined>> {
	const cdp = await page.context().newCDPSession(page);
	// Only the notes tree: the footer's language switch is a summary too.
	const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
	const { nodeId } = await cdp.send('DOM.querySelector', {
		nodeId: root.nodeId,
		selector: '#notes-sidebar'
	});
	const { nodes } = (await cdp.send('Accessibility.queryAXTree', {
		nodeId,
		role: 'DisclosureTriangle'
	})) as {
		nodes: {
			role?: { value?: string };
			name?: { value?: string };
			properties?: { name: string; value: { value?: unknown } }[];
		}[];
	};
	await cdp.detach();
	const rows: Record<string, boolean | undefined> = {};
	for (const node of nodes) {
		const expanded = node.properties?.find((p) => p.name === 'expanded')?.value.value;
		rows[(node.name?.value ?? '').trim()] = expanded as boolean | undefined;
	}
	return rows;
}

test('the arrow and the open state of a folder are the same at every level', async ({
	page,
	baseURL
}) => {
	await signIn(page, `e2e-note-tree-${Date.now()}@example.test`);
	// The tree holds only the folders below and the root Skills folder, which is always there and
	// stays closed (decision 0125).
	await deleteDemoFolder(page);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'T'));
	for (const path of [
		'Casa/Notas.md',
		'Casa/Obras/Cozinha.md',
		'Casa/Obras/Telhado/Orçamento.md'
	]) {
		await client.callTool({ name: 'write_note', arguments: { path, content: `# ${path}` } });
	}
	await client.close();
	await page.setViewportSize({ width: 1440, height: 900 });

	const casa = folderRow(page, 'Casa');
	const obras = folderRow(page, 'Obras');
	const telhado = folderRow(page, 'Telhado');

	await test.step('closed folders: no arrow turned, every row collapsed', async () => {
		await page.goto('/notes', { waitUntil: 'networkidle' });
		await expectArrow(casa, false);
		expect(await announced(page)).toEqual({ Casa: false, Skills: false });
	});

	await test.step('opening each level turns only its own arrow', async () => {
		await casa.click();
		await expectArrow(casa, true);
		// The sub-folder is still closed, so its arrow has not turned.
		await expectArrow(obras, false);
		expect(await announced(page)).toEqual({ Casa: true, Obras: false, Skills: false });

		await obras.click();
		await expectArrow(obras, true);
		await expectArrow(telhado, false);
		expect(await announced(page)).toEqual({
			Casa: true,
			Obras: true,
			Telhado: false,
			Skills: false
		});

		// The keyboard opens a third level the same way.
		await telhado.focus();
		await page.keyboard.press('Enter');
		await expectArrow(telhado, true);
		expect(await announced(page)).toEqual({
			Casa: true,
			Obras: true,
			Telhado: true,
			Skills: false
		});
		expect(describeFindings(await axeFindings(page, 'tree open at three levels'))).toBe('');
	});

	await test.step('closing a sub-folder turns its arrow back, its parent stays open', async () => {
		await obras.click();
		await expectArrow(obras, false);
		await expectArrow(casa, true);
		expect((await announced(page)).Obras).toBe(false);
		expect((await announced(page)).Casa).toBe(true);
	});

	await test.step('a note deep in the tree opens its folders from the first HTML', async () => {
		await page.goto('/notes/Casa/Obras/Telhado/Or%C3%A7amento.md', { waitUntil: 'networkidle' });
		for (const row of [casa, obras, telhado]) await expectArrow(row, true);
		expect(await announced(page)).toEqual({
			Casa: true,
			Obras: true,
			Telhado: true,
			Skills: false
		});
	});

	await test.step('the sidebar reads at the note’s scale; on a phone its rows stay 44 px', async () => {
		const nav = page.getByRole('navigation', { name: 'Notes and folders' });
		const rows = nav.locator(
			'a[data-testid="notes-home"], summary, a[data-testid="note-link"], [data-testid="notes-places"] a'
		);
		const sizes = async () =>
			rows.evaluateAll((els) =>
				els.map((el) => ({
					font: parseFloat(getComputedStyle(el).fontSize),
					height: el.getBoundingClientRect().height,
					icon: Math.max(
						...[...el.querySelectorAll('svg')].map((svg) => svg.getBoundingClientRect().height)
					)
				}))
			);
		const body = async () =>
			parseFloat(
				await page
					.locator('.prose-note')
					.first()
					.evaluate((el) => getComputedStyle(el).fontSize)
			);

		// Home, three folders, their three notes, the Skills folder that is always there (closed),
		// Shared with me and the recycle bin.
		expect(await rows.count()).toBe(10);
		const note = await body();
		expect(note).toBe(15);
		for (const row of await sizes()) {
			expect(Math.abs(row.font - note)).toBeLessThanOrEqual(1);
			expect(row.icon).toBeLessThanOrEqual(16);
		}

		await page.setViewportSize({ width: 390, height: 844 });
		await page.getByTestId('notes-list-toggle').click();
		await expect(nav).toBeVisible();
		for (const row of await sizes()) {
			expect(Math.abs(row.font - note)).toBeLessThanOrEqual(1);
			expect(row.height).toBeGreaterThanOrEqual(44);
		}
		for (const link of await nav.getByTestId('folder-link').all()) {
			const box = (await link.boundingBox())!;
			expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
		}
		expect(describeFindings(await axeFindings(page, 'sidebar open on a phone'))).toBe('');
		await page.screenshot({ path: test.info().outputPath('sidebar-390.png'), fullPage: true });
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.screenshot({ path: test.info().outputPath('sidebar-1440.png') });
	});
});

test('the order of the tree is the person’s, on every device', async ({
	page,
	browser,
	baseURL
}) => {
	const email = `e2e-note-order-${Date.now()}@example.test`;
	await signIn(page, email);
	await deleteDemoFolder(page);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'T'));
	for (const path of ['Semana 10.md', 'Semana 2.md', 'Água.md', 'Zona/Fim.md', 'Arquivo/Nota.md']) {
		await client.callTool({ name: 'write_note', arguments: { path, content: `# ${path}` } });
	}
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Semana 2.md', content: 'changed last' }
	});
	await client.close();

	const order = (on: Page) =>
		on
			.getByRole('navigation', { name: 'Notes and folders' })
			.locator('summary, a[data-testid="note-link"]:visible')
			.allInnerTexts()
			.then((names) => names.map((name) => name.trim()));
	const byName = ['Arquivo', 'Skills', 'Zona', 'Água', 'Semana 2', 'Semana 10'];
	const byChange = ['Arquivo', 'Zona', 'Skills', 'Semana 2', 'Água', 'Semana 10'];
	// The second write of "Semana 2" does not move it.
	const byCreation = ['Arquivo', 'Zona', 'Skills', 'Água', 'Semana 2', 'Semana 10'];
	const mixed = ['Arquivo', 'Zona', 'Água', 'Semana 2', 'Semana 10', 'Skills'];

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/notes', { waitUntil: 'networkidle' });
	expect(await order(page)).toEqual(byName);

	await page.getByRole('button', { name: 'Sort notes' }).click();
	const choice = (name: string) => page.getByRole('menuitemradio', { name, exact: true });
	const changed = choice('Last change');
	await expect(changed).toBeVisible();
	expect(describeFindings(await axeFindings(page, 'the sort menu open'))).toBe('');
	await changed.click();
	await expect.poll(() => order(page)).toEqual(byChange);

	await page.getByRole('button', { name: 'Sort notes' }).click();
	await expect(choice('Name')).toBeVisible();
	await choice('Creation date').click();
	await expect.poll(() => order(page)).toEqual(byCreation);

	// Where the folders go is a choice of its own, and both stay after a reload.
	await page.getByRole('button', { name: 'Sort notes' }).click();
	await choice('Folders mixed with notes').click();
	await expect.poll(() => order(page)).toEqual(mixed);
	await page.reload({ waitUntil: 'networkidle' });
	expect(await order(page)).toEqual(mixed);

	// Another device has it in its first HTML.
	const other = await browser.newContext({ baseURL });
	try {
		const there = await other.newPage();
		await signIn(there, email);
		await there.goto('/notes', { waitUntil: 'networkidle' });
		expect(await order(there)).toEqual(mixed);
	} finally {
		await other.close();
	}
});
