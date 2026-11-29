import { expect, test, type Locator, type Page, type Route } from './helpers/test';
import { axeFindings, describeFindings } from './helpers/axe';
import { createTokenInUi, signUp } from './helpers/flows';
import { BrowserOAuthProvider, connectWithToken, startAuthorization } from './helpers/mcp-client';

/**
 * Choosing folders for an API token and on the consent page: a search field first; without a
 * search, the five folders whose notes changed last, and the chosen ones always; without
 * JavaScript, the full list; a box ticked before the scripts load stays ticked. One assistant
 * connection (the token that writes the notes).
 */

// Written in this order, so the last five are the most recent.
const FOLDERS = ['Arquivo', 'Casa', 'Escola', 'Finanças', 'Jardim', 'Leituras', 'Viagens'];
const RECENT = FOLDERS.slice(-5);

async function shownFolders(list: Locator): Promise<string[]> {
	return list
		.getByRole('checkbox')
		.evaluateAll((boxes) =>
			boxes.map((b) => document.querySelector(`label[for="${b.id}"]`)?.textContent?.trim() ?? '')
		);
}

async function pickSome(page: Page, form: Locator) {
	await form.locator('input[name="folders"][value="some"]').check({ force: true });
	await expect(page.getByTestId('folder-choices')).toBeVisible();
}

test('folder choice: search, the five recent folders, chosen ones stay, and no JavaScript', async ({
	page,
	baseURL
}) => {
	test.setTimeout(180_000);
	await signUp(page, `e2e-folder-choice-${Date.now()}@example.test`);
	const client = await connectWithToken(
		new URL('/mcp', baseURL),
		await createTokenInUi(page, 'Writer')
	);
	for (const folder of FOLDERS) {
		await client.callTool({
			name: 'write_note',
			arguments: { path: `${folder}/Nota.md`, content: `# ${folder}` }
		});
	}
	await client.close();

	await test.step('the API token form: first a search, then the five recent folders', async () => {
		await page.goto('/settings/connections', { waitUntil: 'networkidle' });
		const form = page.locator('form[action="?/createToken"]');
		const list = page.getByTestId('folder-choices');
		// Hidden until "Only some folders" is chosen.
		await expect(list).toBeHidden();
		await pickSome(page, form);
		const search = form.getByRole('searchbox', { name: 'Search folders' });
		await expect(search).toBeVisible();
		const searchBox = (await search.boundingBox())!;
		expect(searchBox.y).toBeLessThan((await list.boundingBox())!.y);
		expect((await shownFolders(list)).sort()).toEqual([...RECENT].sort());
		await expect(page.getByTestId('folder-search-status')).toContainText(
			'folders whose notes changed most recently'
		);
		expect(describeFindings(await axeFindings(page, 'token form, some folders'))).toBe('');

		// A search finds an older folder, accents or not; a chosen one stays without the search.
		await search.fill('arq');
		expect(await shownFolders(list)).toEqual(['Arquivo']);
		// The label covers the whole row, the box included.
		await list.getByText('Arquivo', { exact: true }).click();
		await expect(list.getByRole('checkbox', { name: 'Arquivo' })).toBeChecked();
		await search.fill('financas');
		expect(await shownFolders(list)).toEqual(['Arquivo', 'Finanças']);
		await search.fill('');
		expect((await shownFolders(list)).sort()).toEqual(['Arquivo', ...RECENT].sort());
		await search.fill('nada disto');
		await expect(page.getByTestId('folder-search-status')).toContainText(
			'No folder matches "nada disto".'
		);
		expect(await shownFolders(list)).toEqual(['Arquivo']);

		// Enter in the search does not post the form.
		const url = page.url();
		await search.press('Enter');
		await expect(search).toBeFocused();
		expect(page.url()).toBe(url);
		await expect(page.getByRole('textbox', { name: 'Your token' })).toHaveCount(0);
	});

	await test.step('a forced check clicks the box it aimed at: the page scrolls at once', async () => {
		// Filling a field scrolls it into view. A forced check skips Playwright's wait for a still
		// element, so a smooth scroll still running would carry the box away from the click.
		await page.goto('/settings/connections', { waitUntil: 'networkidle' });
		await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
		const form = page.locator('form[action="?/createToken"]');
		await form.locator('input[name="name"]').fill('Script');
		const scrolled = await page.evaluate(() => window.scrollY);
		expect(scrolled).toBeGreaterThan(0);
		const later = await page.evaluate(
			() =>
				new Promise<number>((done) =>
					requestAnimationFrame(() => requestAnimationFrame(() => done(window.scrollY)))
				)
		);
		expect(later).toBe(scrolled);
		await pickSome(page, form);
		const box = page.getByTestId('folder-choices').getByRole('checkbox').last();
		await box.check({ force: true });
		await expect(box).toBeChecked();
	});

	await test.step('a folder ticked before the page finishes loading stays ticked', async () => {
		// The page's scripts wait until the choice is made, as on a slow connection.
		let release = () => {};
		const loaded = new Promise<void>((done) => (release = done));
		const isScript = (url: URL) =>
			/\.(js|ts|svelte)$/.test(url.pathname) || url.pathname.includes('/@');
		const hold = async (route: Route) => {
			await loaded;
			await route.continue();
		};
		await page.route(isScript, hold);
		await page.goto('/settings/connections', { waitUntil: 'commit' });
		const form = page.locator('form[action="?/createToken"]');
		await form.getByText('Only some folders').click();
		// The oldest folder: after loading, the list keeps it only because it is chosen.
		await form.getByText('Arquivo', { exact: true }).click();
		await form.getByText('Viagens', { exact: true }).click();
		release();
		await expect(form.getByRole('searchbox', { name: 'Search folders' })).toBeVisible();
		await page.unroute(isScript, hold);
		const list = page.getByTestId('folder-choices');
		await expect(list.getByRole('checkbox', { name: 'Arquivo' })).toBeChecked();
		await expect(list.getByRole('checkbox', { name: 'Viagens' })).toBeChecked();
		await expect(form.locator('input[name="folders"][value="some"]')).toBeChecked();
		expect((await shownFolders(list)).sort()).toEqual(['Arquivo', ...RECENT].sort());
	});

	await test.step('without JavaScript the list is the full one, with no search', async () => {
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
		await bare.goto('/settings/connections');
		const form = bare.locator('form[action="?/createToken"]');
		await expect(bare.getByTestId('folder-choices')).toBeHidden();
		await form.getByText('Only some folders').click();
		await expect(bare.getByTestId('folder-choices')).toBeVisible();
		await expect(form.getByRole('searchbox')).toHaveCount(0);
		// Every folder, with the Demo folder the account started with.
		expect((await shownFolders(bare.getByTestId('folder-choices'))).sort()).toEqual(
			[...FOLDERS, 'Demo', 'Demo/Skills'].sort()
		);
		await context.close();
	});

	await test.step('the consent page offers the same choice', async () => {
		// Only the page is loaded: no second connection is made.
		const assistant = new BrowserOAuthProvider('http://127.0.0.1:31697/callback', 'Outro');
		const url = await startAuthorization(new URL('/mcp', baseURL), assistant);
		await page.goto(url.href, { waitUntil: 'networkidle' });
		await expect(page).toHaveURL(/\/connect\?/);
		const form = page.locator('form').filter({ has: page.locator('input[name="folders"]') });
		await pickSome(page, form);
		const list = page.getByTestId('folder-choices');
		expect((await shownFolders(list)).sort()).toEqual([...RECENT].sort());
		await form.getByRole('searchbox', { name: 'Search folders' }).fill('escola');
		expect(await shownFolders(list)).toEqual(['Escola']);
		expect(describeFindings(await axeFindings(page, '/connect, some folders'))).toBe('');
		await page.screenshot({ path: test.info().outputPath('consent-folders.png'), fullPage: true });
	});
});
