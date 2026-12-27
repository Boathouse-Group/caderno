import { expect, test, type Locator, type Page } from './helpers/test';
import { axeFindings, describeFindings } from './helpers/axe';
import { createTokenInUi, signIn } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';

/**
 * The note page (decision 0049): a blocked external image gets a link that opens it in a new
 * tab, and so does a link to another site (decision 0169); the note's actions are icon buttons
 * in one row at every width, each named by a tooltip; the notes panel holds the search, "New
 * note" and "New folder", the tree, "Shared with me" and the recycle bin, and never sits above
 * the note on a phone. Screenshots at 390 and 1440 px go to the test output.
 */

const NOTE = '/notes/Casa/Obras.md';
const content = [
	'# Obras',
	'',
	'A planta: ![Planta da cozinha](https://images.example.test/planta.png?reader=1)',
	'',
	'E um esboço local: ![Esboço](esboco.png)',
	'',
	'Orçamento fechado em março, com a [loja](https://shop.example.test/tintas).',
	'',
	'A mesma nota, [pelo endereço completo](ORIGIN/notes/Casa/Obras.md).'
].join('\n');

/** Every action of a note the person owns, in order, with its accessible name. */
const ACTIONS = [
	['note-edit', 'Edit'],
	['note-protect', 'Protect'],
	['note-history', 'History'],
	['note-download', 'Download'],
	['note-print', 'Print'],
	['note-rename', 'Rename or move'],
	['note-delete', 'Delete']
] as const;

async function expectOneRow(page: Page, width: number) {
	const boxes = [];
	for (const [id, name] of ACTIONS) {
		const action = page.getByTestId(id);
		await expect(action).toBeVisible();
		await expect(action).toHaveAccessibleName(name);
		// Icon only: the name is not printed on the button.
		expect((await action.innerText()).trim()).toBe('');
		boxes.push((await action.boundingBox())!);
	}
	for (const box of boxes) {
		expect(Math.abs(box.y - boxes[0].y)).toBeLessThan(2);
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(width);
		expect(box.height).toBeGreaterThanOrEqual(width < 640 ? 44 : 40);
		expect(box.width).toBeGreaterThanOrEqual(width < 640 ? 44 : 40);
	}
}

/** Interface size: the action icons are 18 px, whatever the size of the note's reading text. */
async function expectInterfaceSize(page: Page) {
	const icon = (await page.getByTestId('note-history').locator('svg').boundingBox())!;
	expect(Math.round(icon.height)).toBe(18);
}

/** One line of text: a button whose label wrapped would be taller. */
async function expectOneLine(button: Locator) {
	const box = (await button.boundingBox())!;
	expect(box.height).toBeLessThan(48);
	expect(await button.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
}

test('a blocked image, its link, and the note layout at 390 and 1440 px', async ({
	page,
	baseURL
}) => {
	test.setTimeout(180_000);
	await signIn(page, `e2e-note-layout-${Date.now()}@example.test`);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'S'));
	await client.callTool({
		name: 'write_note',
		arguments: {
			path: 'Casa/Obras.md',
			content: content.replace('ORIGIN', new URL(baseURL!).origin)
		}
	});
	await client.close();

	await test.step('the image never loads; a discreet link opens it in a new tab', async () => {
		const requests: string[] = [];
		page.on('request', (r) => requests.push(r.url()));
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(NOTE, { waitUntil: 'networkidle' });
		const note = page.getByTestId('note-content');
		await expect(note.locator('img')).toHaveCount(0);
		await expect(note.locator('.image-placeholder').first()).toContainText('Planta da cozinha');
		expect(requests.some((u) => u.includes('images.example.test'))).toBe(false);

		const links = note.locator('a.image-link');
		await expect(links).toHaveCount(1);
		const link = links.first();
		await expect(link).toHaveAttribute('href', 'https://images.example.test/planta.png?reader=1');
		await expect(link).toHaveAttribute('target', '_blank');
		await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
		await expect(link).toHaveAttribute('referrerpolicy', 'no-referrer');
		await expect(link).toHaveAccessibleName(
			'Open image from images.example.test (opens in a new tab)'
		);
		// Reachable by keyboard, with the focus ring.
		await link.focus();
		await expect(link).toBeFocused();

		// The image's address answers from the test, so nothing leaves the machine.
		let referer: string | undefined = 'unset';
		await page.context().route('https://images.example.test/**', (route) => {
			referer = route.request().headers()['referer'];
			return route.fulfill({ status: 200, contentType: 'text/plain', body: 'image' });
		});
		const [popup] = await Promise.all([page.context().waitForEvent('page'), link.click()]);
		await popup.waitForLoadState();
		expect(popup.url()).toContain('images.example.test/planta.png');
		// The new tab gets no referrer and no handle on the note.
		expect(referer).toBeUndefined();
		expect(await popup.evaluate(() => window.opener === null)).toBe(true);
		await popup.close();
	});

	await test.step('a link to another site opens a new tab, and the note stays', async () => {
		const note = page.getByTestId('note-content');
		const link = note.getByRole('link', { name: 'loja (opens in a new tab)', exact: true });
		await page
			.context()
			.route('https://shop.example.test/**', (route) =>
				route.fulfill({ status: 200, contentType: 'text/plain', body: 'shop' })
			);
		const [popup] = await Promise.all([page.context().waitForEvent('page'), link.click()]);
		await popup.waitForLoadState();
		expect(popup.url()).toBe('https://shop.example.test/tintas');
		expect(await popup.evaluate(() => window.opener === null)).toBe(true);
		await popup.close();
		expect(new URL(page.url()).pathname).toBe(NOTE);
		// Text copied from the note leaves out the words for screen readers.
		const copied = await link.evaluate((el) => {
			getSelection()!.selectAllChildren(el.parentElement!);
			return getSelection()!.toString();
		});
		expect(copied).toContain('com a loja.');
		// A link to this site opens here, whole address or not.
		const own = note.getByRole('link', { name: 'pelo endereço completo', exact: true });
		await expect(own).not.toHaveAttribute('target');
	});

	await test.step('at 1440 px: icon actions with tooltips, Edit first and primary', async () => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto(NOTE, { waitUntil: 'networkidle' });
		await page.screenshot({ path: test.info().outputPath('note-1440.png'), fullPage: true });
		await expectOneRow(page, 1440);
		await expectInterfaceSize(page);
		const edit = page.getByTestId('note-edit');
		// Primary is sky with ink: the button's colour and its icon's.
		expect(await edit.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
			'rgb(137, 205, 252)'
		);
		expect(await edit.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(26, 29, 36)');
		const first = page.getByTestId('note-actions').locator('a, button').first();
		await expect(first).toHaveAttribute('data-testid', 'note-edit');

		// The pointer resting on an action shows its name; so does keyboard focus.
		await page.getByTestId('note-history').hover();
		await expect(page.getByRole('tooltip', { name: 'History' })).toBeVisible();
		expect(describeFindings(await axeFindings(page, 'note, tooltip open'))).toBe('');
		await page.mouse.move(0, 0);
		await expect(page.getByRole('tooltip', { name: 'History' })).toBeHidden();
		await page.getByTestId('note-download').focus();
		await page.keyboard.press('Tab');
		await expect(page.getByTestId('note-print')).toBeFocused();
		await expect(page.getByRole('tooltip', { name: 'Print' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('tooltip', { name: 'Print' })).toBeHidden();
		await expect(page.getByTestId('note-print')).toBeFocused();

		// The note starts on the first screen.
		expect((await page.getByTestId('note-content').boundingBox())!.y).toBeLessThan(900);
	});

	await test.step('before any script runs, the names are there and the tooltips hidden', async () => {
		const context = await page
			.context()
			.browser()!
			.newContext({
				javaScriptEnabled: false,
				ignoreHTTPSErrors: true,
				baseURL,
				storageState: await page.context().storageState()
			});
		const bare = await context.newPage();
		await bare.setViewportSize({ width: 1440, height: 900 });
		await bare.goto(NOTE);
		for (const [id, name] of ACTIONS) {
			await expect(bare.getByTestId(id)).toHaveAccessibleName(name);
		}
		await expect(bare.getByText('Rename or move', { exact: true })).toBeHidden();
		await expect(bare.locator('[data-slot="tooltip-content"]:visible')).toHaveCount(0);
		await context.close();
	});

	await test.step('at 1440 px: search on top of the folders card, places at its end', async () => {
		const header = page.getByTestId('site-header');
		await expect(header.getByRole('link', { name: 'Search' })).toHaveCount(0);
		const card = page.getByTestId('notes-card');
		const search = card.getByRole('search');
		await expect(search).toBeVisible();
		const field = search.getByRole('searchbox', { name: 'Search your notes' });
		const cardBox = (await card.boundingBox())!;
		const fieldBox = (await field.boundingBox())!;
		expect(fieldBox.y - cardBox.y).toBeLessThan(24);
		await expect(page.getByTestId('notes-search-phone')).toBeHidden();

		// Shared with me and the recycle bin close the tree, inside the card, drawn like folders.
		const nav = card.getByRole('navigation', { name: 'Notes and folders' });
		const links = nav.getByRole('link');
		await expect(links.nth(-2)).toHaveAccessibleName('Shared with me');
		await expect(links.last()).toHaveAccessibleName('Recycle bin');
		const folder = (await nav.locator('summary').first().boundingBox())!;
		const bin = (await links.last().boundingBox())!;
		expect(bin.y).toBeGreaterThan(folder.y);
		expect(Math.abs(bin.height - folder.height)).toBeLessThan(2);

		for (const id of ['new-note', 'new-folder']) await expectOneLine(page.getByTestId(id));

		await field.fill('março');
		await field.press('Enter');
		await expect(page).toHaveURL(/\/search\?q=mar%C3%A7o$/);
		await expect(page.getByTestId('search-results')).toContainText('Obras');
	});

	await test.step('at 390 px: the same row of icons, names on a long press', async () => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto(NOTE, { waitUntil: 'networkidle' });
		await expect(page.getByTestId('new-note')).toBeHidden();
		await expect(page.getByTestId('new-folder')).toBeHidden();
		await expectOneRow(page, 390);
		await expectInterfaceSize(page);
		// The note's text comes before anything to create, and is near the top of the screen.
		expect((await page.getByTestId('note-content').boundingBox())!.y).toBeLessThan(844);
		await page.screenshot({ path: test.info().outputPath('note-390.png'), fullPage: true });

		// A finger has no hover: holding an action shows its name, and does not run it. Chrome still
		// sends a click after a touch shorter than its own long press, at a time of its choosing.
		const cdp = await page.context().newCDPSession(page);
		await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
		const box = (await page.getByTestId('note-rename').boundingBox())!;
		const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
		await expect(page.getByRole('tooltip', { name: 'Rename or move' })).toBeVisible();
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		await page.screenshot({ path: test.info().outputPath('note-390-tooltip.png') });
		await expect(page.getByTestId('rename-note-dialog')).toHaveCount(0);
		// A short tap still runs it.
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		await expect(page.getByTestId('rename-note-dialog')).toBeVisible();
		await page.keyboard.press('Escape');
		await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
	});

	await test.step('at 390 px: search on top of the notes panel, then New note', async () => {
		const toggle = page.getByTestId('notes-list-toggle');
		await expect(toggle).toHaveAccessibleName('Open folders and notes');
		await toggle.click();
		await expect(toggle).toHaveAccessibleName('Hide the list');
		const search = page.getByTestId('notes-search-phone');
		await expect(search).toBeVisible();
		await expect(page.getByTestId('notes-search-wide')).toBeHidden();
		const newNote = page.getByTestId('new-note');
		await expect(newNote).toBeVisible();
		await expect(page.getByTestId('new-folder')).toBeVisible();
		expect((await search.boundingBox())!.y).toBeLessThan((await newNote.boundingBox())!.y);
		for (const id of ['new-note', 'new-folder']) await expectOneLine(page.getByTestId(id));
		// The search comes first in the focus order of the panel, too.
		await toggle.focus();
		await page.keyboard.press('Tab');
		await expect(search.getByRole('searchbox')).toBeFocused();
		expect(describeFindings(await axeFindings(page, 'notes panel at 390 px'))).toBe('');
		await page.screenshot({ path: test.info().outputPath('note-390-list.png'), fullPage: true });
	});
});
