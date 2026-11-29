import { expect, test, type Browser, type Locator, type Page } from './helpers/test';
import { axeFindings, describeFindings, type AxeFinding } from './helpers/axe';
import { createTokenInUi, deleteDemoFolder, shareFolder, signUp } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';

/**
 * Home and favourites: "Home" at the top of the sidebar opens the notes page, whose
 * Favourites come before Recent. A star under a note's title, and on each card of Home, marks
 * and unmarks it, with or without scripts. Each person has their own favourites, and a note
 * they can no longer read never shows.
 */

async function writeNotes(page: Page, baseURL: string, notes: Record<string, string>) {
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'F'));
	for (const [path, content] of Object.entries(notes)) {
		await client.callTool({ name: 'write_note', arguments: { path, content } });
	}
	await client.close();
}

const favourites = (page: Page) => page.getByTestId('favourites');
const recentCard = (page: Page, name: string) =>
	page.getByTestId('recent').getByTestId('note-card').filter({ hasText: name });

/** The names of the favourites on Home, in order. */
async function favouriteNames(page: Page): Promise<string[]> {
	await page.goto('/notes', { waitUntil: 'networkidle' });
	return (await favourites(page).getByTestId('favourite-link').allInnerTexts()).map(
		(t) => t.split('\n')[0]
	);
}

/**
 * The frame a star is drawn in (its box, outline and fill), and whether its icon is filled. The
 * pointer moves away first, so hover does not change the background.
 */
async function starLook(page: Page, star: Locator) {
	await page.mouse.move(0, 0);
	const box = (await star.boundingBox())!;
	const look = await star.evaluate((el) => {
		const style = getComputedStyle(el);
		return {
			border: `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`,
			background: style.backgroundColor,
			radius: style.borderTopLeftRadius,
			filled: el.querySelector('svg')?.getAttribute('fill') === 'currentColor'
		};
	});
	const { filled, ...frame } = look;
	return { frame: { ...frame, width: box.width, height: box.height }, filled };
}

/** A page with scripts turned off, signed in as the person of `page`. */
async function withoutScripts(browser: Browser, page: Page, baseURL: string) {
	const context = await browser.newContext({
		javaScriptEnabled: false,
		ignoreHTTPSErrors: true,
		baseURL,
		viewport: { width: 1440, height: 900 },
		storageState: await page.context().storageState()
	});
	return { context, bare: await context.newPage() };
}

test('mark and unmark favourites from a note and from Recent, on Home', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(180_000);
	await signUp(page, `e2e-favourites-${Date.now()}@example.test`);
	await writeNotes(page, baseURL!, { 'Casa/Obras.md': 'Obras.', 'Ideias.md': 'Ideias.' });
	await page.setViewportSize({ width: 1440, height: 900 });

	const found: AxeFinding[] = [];
	await test.step('Home is first in the sidebar; with no favourites it says how to mark one', async () => {
		await page.goto('/notes/Ideias.md', { waitUntil: 'networkidle' });
		const home = page.getByTestId('notes-home');
		await expect(home).toHaveAccessibleName('Home');
		await expect(home).not.toHaveAttribute('aria-current', 'page');
		// Before the folders of the tree.
		const nav = page.locator('#notes-sidebar');
		await expect(nav.locator('a, summary').first()).toHaveAttribute('data-testid', 'notes-home');
		await home.click();
		await expect(page).toHaveURL(/\/notes$/);
		await expect(page.getByTestId('notes-home')).toHaveAttribute('aria-current', 'page');

		const headings = await page.getByRole('heading', { level: 2 }).allInnerTexts();
		expect(headings.indexOf('Favourites')).toBeGreaterThanOrEqual(0);
		expect(headings.indexOf('Favourites')).toBeLessThan(headings.indexOf('Recent'));
		await expect(page.getByTestId('favourites-empty')).toHaveText(
			'No favourites yet. To mark a note, press the star under its title, or the star of a note under Recent.'
		);
		found.push(...(await axeFindings(page, 'home, no favourites, 1440')));
	});

	await test.step('the star of a card in Recent marks the note, and its tooltip names it', async () => {
		const star = recentCard(page, 'Obras').getByTestId('favourite-toggle');
		await expect(star).toHaveAccessibleName('Favourite: Obras');
		await expect(star).toHaveAttribute('aria-pressed', 'false');
		const off = await starLook(page, star);
		expect(off.filled).toBe(false);
		await star.hover();
		await expect(page.getByRole('tooltip', { name: 'Favourite: Obras' })).toBeVisible();
		await star.click();
		await expect(star).toHaveAttribute('aria-pressed', 'true');
		// The same frame in both states: only the star fills.
		await expect.poll(() => starLook(page, star)).toEqual({ frame: off.frame, filled: true });
		await expect(page.getByTestId('favourites-empty')).toHaveCount(0);
		await expect(favourites(page).getByTestId('favourite-link')).toHaveText([/Obras/]);
	});

	await test.step('the star under a note’s title marks and unmarks it', async () => {
		await page.goto('/notes/Ideias.md', { waitUntil: 'networkidle' });
		const star = page.getByTestId('note-favourite');
		await expect(star).toHaveAccessibleName('Favourite');
		await expect(star).toHaveAttribute('aria-pressed', 'false');
		// In the row of actions, right after Edit.
		const actions = page.getByTestId('note-actions').locator('a, button');
		await expect(actions.nth(1)).toHaveAttribute('data-testid', 'note-favourite');
		const off = await starLook(page, star);
		expect(off.filled).toBe(false);
		// Drawn like the other icon actions of the row, such as print.
		expect(off.frame).toEqual((await starLook(page, page.getByTestId('note-print'))).frame);
		await star.click();
		await expect(star).toHaveAttribute('aria-pressed', 'true');
		await expect.poll(() => starLook(page, star)).toEqual({ frame: off.frame, filled: true });
		// The keyboard's focus ring still shows on the pressed star.
		await page.getByTestId('note-edit').focus();
		await page.keyboard.press('Tab');
		await expect(star).toBeFocused();
		await expect(star).toHaveCSS('outline-style', 'solid');
		await expect(star).toHaveCSS('outline-width', '2px');
		expect(await favouriteNames(page)).toEqual(['Ideias', 'Obras']);

		await page.goto('/notes/Casa/Obras.md', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('note-favourite')).toHaveAttribute('aria-pressed', 'true');
		await page.getByTestId('note-favourite').click();
		await expect(page.getByTestId('note-favourite')).toHaveAttribute('aria-pressed', 'false');
		expect(await favouriteNames(page)).toEqual(['Ideias']);
	});

	await test.step('the star of a card unmarks it too, and the empty state comes back', async () => {
		await expect(recentCard(page, 'Ideias').getByTestId('favourite-toggle')).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		await favourites(page).getByTestId('favourite-toggle').click();
		await expect(page.getByTestId('favourites-empty')).toBeVisible();
		await expect(recentCard(page, 'Ideias').getByTestId('favourite-toggle')).toHaveAttribute(
			'aria-pressed',
			'false'
		);
	});

	await test.step('a note in the recycle bin leaves the favourites, and a restore brings it back', async () => {
		await page.goto('/notes/Casa/Obras.md', { waitUntil: 'networkidle' });
		await page.getByTestId('note-favourite').click();
		await expect(page.getByTestId('note-favourite')).toHaveAttribute('aria-pressed', 'true');
		await page.getByTestId('note-delete').click();
		await page
			.getByTestId('delete-note-dialog')
			.getByRole('button', { name: 'Delete note' })
			.click();
		await expect(page).toHaveURL(/\/notes\?|\/notes$/);
		expect(await favouriteNames(page)).toEqual([]);

		await page.goto('/trash', { waitUntil: 'networkidle' });
		await page
			.getByTestId('trash-item')
			.filter({ hasText: 'Obras.md' })
			.getByRole('button', { name: /restore/i })
			.click();
		await expect(page).toHaveURL(/\/notes\/Casa\/Obras\.md$/);
		await expect(page.getByTestId('note-favourite')).toHaveAttribute('aria-pressed', 'true');
		expect(await favouriteNames(page)).toEqual(['Obras']);
		found.push(...(await axeFindings(page, 'note, favourite, 1440')));
	});

	await test.step('at 390 px: 44 px stars, the note’s actions in one row, no violations', async () => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/notes', { waitUntil: 'networkidle' });
		for (const star of await page.getByTestId('favourite-toggle').all()) {
			const box = (await star.boundingBox())!;
			expect(box.width).toBeGreaterThanOrEqual(44);
			expect(box.height).toBeGreaterThanOrEqual(44);
		}
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			390
		);
		await page.screenshot({ path: test.info().outputPath('home-390.png'), fullPage: true });
		found.push(...(await axeFindings(page, 'home, favourites, 390')));

		await page.goto('/notes/Casa/Obras.md', { waitUntil: 'networkidle' });
		const boxes = [];
		for (const action of await page.getByTestId('note-actions').locator('a, button').all()) {
			boxes.push((await action.boundingBox())!);
		}
		expect(boxes.length).toBe(8);
		for (const box of boxes) {
			expect(Math.abs(box.y - boxes[0].y)).toBeLessThan(2);
			expect(box.width).toBeGreaterThanOrEqual(44);
			expect(box.x + box.width).toBeLessThanOrEqual(390);
		}
		found.push(...(await axeFindings(page, 'note, favourite, 390')));
		await page.setViewportSize({ width: 1440, height: 900 });
	});
	expect(found, describeFindings(found)).toEqual([]);

	await test.step('without scripts the star is a form post, on the note and on Home', async () => {
		const { context, bare } = await withoutScripts(browser, page, baseURL!);
		await bare.goto('/notes/Ideias.md');
		await expect(bare.getByTestId('note-favourite')).toHaveAttribute('aria-pressed', 'false');
		await bare.getByTestId('note-favourite').click();
		await expect(bare.getByTestId('note-favourite')).toHaveAttribute('aria-pressed', 'true');

		await bare.goto('/notes');
		await expect(favourites(bare).getByTestId('favourite-link')).toHaveText([/Ideias/, /Obras/]);
		await favourites(bare)
			.getByTestId('note-card')
			.filter({ hasText: 'Ideias' })
			.getByTestId('favourite-toggle')
			.click();
		await bare.goto('/notes');
		await expect(favourites(bare).getByTestId('favourite-link')).toHaveText([/Obras/]);
		await context.close();
	});
});

test('Home is compact: eight notes fit about a screen on a phone, long names never overflow', async ({
	page,
	baseURL
}) => {
	test.setTimeout(180_000);
	await signUp(page, `e2e-fav-compact-${Date.now()}@example.test`);
	// Home holds exactly the eight notes below.
	await deleteDemoFolder(page);
	const long =
		'Arquivo de projetos antigos/Clientes e fornecedores de dois mil e vinte e seis/Reuniões trimestrais';
	const notes: Record<string, string> = {
		[`${long}/Ata da reunião trimestral com todos os fornecedores e os clientes do norte.md`]:
			'Ata.',
		'Casa/Umapalavrasemespaçosquenãocabenumalinhadeumtelemóvelpequenoemnenhumcaso.md': 'Longa.'
	};
	for (const name of ['Obras', 'Ideias', 'Viagens', 'Leituras', 'Receitas', 'Contas']) {
		notes[`Casa/${name}.md`] = `${name}.`;
	}
	await writeNotes(page, baseURL!, notes);

	await test.step('at 390 px every note is a favourite and recent', async () => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/notes', { waitUntil: 'networkidle' });
		const recent = page.getByTestId('recent');
		await expect(recent.getByTestId('note-card')).toHaveCount(8);
		for (let i = 0; i < 8; i++) {
			const star = recent
				.getByTestId('favourite-toggle')
				.and(page.locator('[aria-pressed="false"]'))
				.first();
			await star.click();
			await expect(favourites(page).getByTestId('note-card')).toHaveCount(i + 1);
		}
	});

	const found: AxeFinding[] = [];
	await test.step('eight notes take less than a screen, both sections about two', async () => {
		const viewport = 844;
		for (const section of [favourites(page), page.getByTestId('recent')]) {
			const list = (await section.getByTestId('note-list').boundingBox())!;
			expect(list.height).toBeLessThanOrEqual(viewport);
		}
		const top = (await favourites(page).boundingBox())!.y;
		const recent = (await page.getByTestId('recent').boundingBox())!;
		expect(recent.y + recent.height - top).toBeLessThanOrEqual(2 * viewport);
		await page.screenshot({ path: test.info().outputPath('home-compact-390.png'), fullPage: true });
		found.push(...(await axeFindings(page, 'home, compact, 390')));
	});

	await test.step('long titles wrap to two lines at most and long folders are cut, with no overflow', async () => {
		for (const width of [390, 1440]) {
			await page.setViewportSize({ width, height: width > 600 ? 900 : 844 });
			expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
				width
			);
			for (const card of await page.getByTestId('note-card').all()) {
				const box = (await card.boundingBox())!;
				expect(box.x + box.width).toBeLessThanOrEqual(width);
				const star = (await card.getByTestId('favourite-toggle').boundingBox())!;
				expect(star.x + star.width).toBeLessThanOrEqual(box.x + box.width);
				// Nothing inside the row is wider than the row itself.
				expect(
					await card.evaluate((li) =>
						[...li.querySelectorAll('span')].every(
							(span) => span.getBoundingClientRect().right <= li.getBoundingClientRect().right + 0.5
						)
					)
				).toBe(true);
			}
			const title = page
				.getByTestId('recent')
				.getByTestId('note-card')
				.filter({ hasText: 'Ata da reunião' })
				.locator('a > span > span')
				.first();
			const lines = await title.evaluate(
				(el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)
			);
			expect(Math.round(lines)).toBeLessThanOrEqual(2);
			const where = page
				.getByTestId('recent')
				.getByTestId('note-card')
				.filter({ hasText: 'Ata da reunião' })
				.getByText(/^In Arquivo/);
			expect(await where.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
		}
		await page.screenshot({
			path: test.info().outputPath('home-compact-1440.png'),
			fullPage: true
		});
		found.push(...(await axeFindings(page, 'home, compact, 1440')));
		expect(found, describeFindings(found)).toEqual([]);
	});
});

test('Home shows a short date: the folder is not cut on a phone, the date never is, the full text stays', async ({
	page,
	baseURL
}) => {
	test.setTimeout(180_000);
	await signUp(page, `e2e-fav-date-${Date.now()}@example.test`);
	const long = 'Arquivo de projetos antigos/Clientes e fornecedores de dois mil e vinte e seis';
	await writeNotes(page, baseURL!, {
		'Restaurante/Jantar.md': 'Jantar.',
		[`${long}/Ata.md`]: 'Ata.'
	});
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/notes', { waitUntil: 'networkidle' });

	const short = /^[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}\s[AP]M$/;
	const full = /^Updated [A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2}\s[AP]M$/;

	await test.step('a normal folder name is whole and the date is short', async () => {
		const card = recentCard(page, 'Jantar');
		const where = card.getByText(/^In Restaurante$/);
		expect(await where.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
		const time = card.locator('time');
		await expect(time.locator('[aria-hidden="true"]')).toHaveText(short);
		expect((await time.boundingBox())!.width).toBeLessThan(120);
	});

	await test.step('the full text is the title and what a screen reader reads, once', async () => {
		const card = recentCard(page, 'Jantar');
		const time = card.locator('time');
		await expect(time).toHaveAttribute('title', full);
		await expect(time).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/);
		const title = (await time.getAttribute('title'))!;
		await expect(time.locator('.sr-only')).toHaveText(title);
		const link = card.getByTestId('note-link');
		await expect(link).toHaveAccessibleName(new RegExp(`In Restaurante\\s+${title}$`));
		// The link's name is its first line; the lines below are its children.
		const name = (await link.ariaSnapshot()).split('\n')[0];
		expect(name.split('Updated')).toHaveLength(2);
	});

	await test.step('a very long folder name is cut and the date stays whole', async () => {
		const card = recentCard(page, 'Ata');
		const where = card.getByText(/^In Arquivo/);
		expect(await where.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
		const time = card.locator('time');
		await expect(time.locator('[aria-hidden="true"]')).toHaveText(short);
		const box = (await time.boundingBox())!;
		const cardBox = (await card.boundingBox())!;
		const starBox = (await card.getByTestId('favourite-toggle').boundingBox())!;
		expect(box.width).toBeLessThan(120);
		expect(box.x + box.width).toBeLessThanOrEqual(starBox.x);
		expect(box.x + box.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
		expect(await time.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
	});
});

test('two people in a shared folder have their own favourites; a revoked share hides them', async ({
	browser,
	baseURL
}) => {
	test.setTimeout(180_000);
	const stamp = Date.now();
	const friendEmail = `e2e-fav-friend-${stamp}@example.test`;
	const ownerPage = await (await browser.newContext()).newPage();
	const friendPage = await (await browser.newContext()).newPage();
	await signUp(ownerPage, `e2e-fav-owner-${stamp}@example.test`);
	await writeNotes(ownerPage, baseURL!, {
		'Viagem/Plano.md': 'Plano.',
		'Viagem/Mala.md': 'Mala.'
	});
	await signUp(friendPage, friendEmail);

	await test.step('the owner shares the folder and the friend accepts it', async () => {
		await shareFolder(ownerPage, 'Viagem', friendEmail);
		await friendPage.goto('/shared', { waitUntil: 'networkidle' });
		await friendPage.getByTestId('accept-share').click();
		await expect(friendPage.getByTestId('shared-card')).toContainText('@Viagem');
	});

	await test.step('each marks a different note and sees only their own', async () => {
		await ownerPage.goto('/notes/Viagem/Plano.md', { waitUntil: 'networkidle' });
		await ownerPage.getByTestId('note-favourite').click();
		await expect(ownerPage.getByTestId('note-favourite')).toHaveAttribute('aria-pressed', 'true');

		await friendPage.goto('/notes/@Viagem/Mala.md', { waitUntil: 'networkidle' });
		await friendPage.getByTestId('note-favourite').click();
		await expect(friendPage.getByTestId('note-favourite')).toHaveAttribute('aria-pressed', 'true');
		await friendPage.goto('/notes/@Viagem/Plano.md', { waitUntil: 'networkidle' });
		await expect(friendPage.getByTestId('note-favourite')).toHaveAttribute('aria-pressed', 'false');

		expect(await favouriteNames(ownerPage)).toEqual(['Plano']);
		expect(await favouriteNames(friendPage)).toEqual(['Mala']);
		await expect(favourites(friendPage)).toContainText('In @Viagem');
	});

	await test.step('when the owner stops sharing, the friend’s favourite is gone', async () => {
		await ownerPage.goto('/settings/sharing', { waitUntil: 'networkidle' });
		await ownerPage
			.getByTestId('share-card')
			.getByRole('button', { name: /stop sharing/i })
			.click();
		await ownerPage
			.getByRole('alertdialog')
			.getByRole('button', { name: /stop sharing/i })
			.click();
		await expect(ownerPage.getByTestId('share-card')).toHaveCount(0);

		expect(await favouriteNames(friendPage)).toEqual([]);
		await expect(friendPage.getByTestId('favourites-empty')).toBeVisible();
		await expect(friendPage.locator('main')).not.toContainText('Mala');
		expect(await favouriteNames(ownerPage)).toEqual(['Plano']);
	});
});
