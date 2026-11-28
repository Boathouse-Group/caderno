import { expect, test, type Page } from './helpers/test';
import { axeFindings, describeFindings, type AxeFinding } from './helpers/axe';
import { createTokenInUi, signUp } from './helpers/flows';
import { usableWidth } from './helpers/layout';
import { connectWithToken } from './helpers/mcp-client';

/**
 * One page width for every signed-in page (decision 0066): the settings, every tab, have the
 * notebook's 1280 px, their cards take all of it, and the fields keep the width of what is
 * typed in them.
 */

const NOTE = 'Casa/Obras.md';

/** The tabs of the settings every account has; Team joins them where teams are on. */
const SETTINGS = [
	'/settings/connections',
	'/settings/folders',
	'/settings/sharing',
	'/settings/skills',
	'/settings/activity',
	'/settings/sign-in',
	'/settings/data',
	'/settings/plan'
];

/** The other signed-in pages: the notebook view and a note's history. */
const OTHERS = [
	'/notes',
	`/notes/${NOTE}`,
	'/folder/Casa',
	'/search?q=obras',
	'/trash',
	'/shared',
	`/history/${NOTE}`,
	// The team offer on the plan page, as it shows without JavaScript.
	'/settings/plan?team'
];

/** The box of the page's content: the first element in `main`, whatever the page. */
async function pageBox(page: Page) {
	return page.evaluate(() => {
		const box = document.querySelector('#main')!.firstElementChild!.getBoundingClientRect();
		return { left: box.left, width: box.width };
	});
}

test('every signed-in page has the same width, and settings fields keep theirs', async ({
	page,
	baseURL
}) => {
	test.setTimeout(240_000);
	await signUp(page, `e2e-page-width-${Date.now()}@example.test`);
	const client = await connectWithToken(new URL('/mcp', baseURL), await createTokenInUi(page, 'P'));
	await client.callTool({ name: 'write_note', arguments: { path: NOTE, content: 'Obras.' } });
	await client.close();
	await page.setViewportSize({ width: 1440, height: 900 });

	await page.goto('/settings/connections', { waitUntil: 'networkidle' });
	const team = page.getByRole('navigation', { name: 'Settings' }).getByRole('link', {
		name: 'Team'
	});
	const tabs = (await team.count()) > 0 ? [...SETTINGS, '/settings/team'] : SETTINGS;

	await test.step('at 1440 px every page is 1280 px wide, centred', async () => {
		for (const path of [...tabs, ...OTHERS]) {
			await page.goto(path, { waitUntil: 'networkidle' });
			// Polled: in development the stylesheet can still be arriving from the server.
			await expect.poll(async () => (await pageBox(page)).width, { message: path }).toBe(1280);
			// Centred in the width the page lays out in, which the scrollbar's room has narrowed.
			expect((await pageBox(page)).left, path).toBe(((await usableWidth(page)) - 1280) / 2);
			const name = path.replace(/[^a-z]+/gi, '-').replace(/^-|-$/g, '');
			await page.screenshot({ path: test.info().outputPath(`${name}-1440.png`), fullPage: true });
		}
	});

	await test.step('settings cards take the page, fields keep their caps', async () => {
		await page.goto('/settings/connections', { waitUntil: 'networkidle' });
		const content = (await page.getByTestId('settings-page').boundingBox())!;
		const inner = content.width - 2 * 32;
		const card = page.locator('form[action="?/createToken"]').locator('xpath=..');
		expect(Math.abs((await card.boundingBox())!.width - inner)).toBeLessThanOrEqual(1);
		// A name: 448 px at most. A list of addresses: 672 px at most.
		const name = page.locator('form[action="?/createToken"] input[name="name"]');
		expect((await name.boundingBox())!.width).toBeLessThanOrEqual(448);
		const uris = page.locator('textarea[name="redirectUris"]');
		expect((await uris.boundingBox())!.width).toBeLessThanOrEqual(672);
		// The choices of access, two per row, stay at a readable size.
		expect((await page.getByTestId('scope-access').boundingBox())!.width).toBeLessThanOrEqual(768);

		// The share form, in the folder's page as it opens without scripts.
		await page.goto('/folder/Casa?share', { waitUntil: 'networkidle' });
		const email = page.getByTestId('share-in-page').locator('input[name="email"]');
		expect((await email.boundingBox())!.width).toBeLessThanOrEqual(448);
		const access = await page
			.locator('input[name="access"]')
			.first()
			.evaluate((input) => input.closest('.grid')!.getBoundingClientRect().width);
		expect(access).toBeLessThanOrEqual(768);

		await page.goto('/settings/skills', { waitUntil: 'networkidle' });
		expect((await page.locator('input[name="title"]').boundingBox())!.width).toBeLessThanOrEqual(
			448
		);
		const description = page.locator('input[name="description"]');
		expect((await description.boundingBox())!.width).toBeLessThanOrEqual(672);
		expect((await page.locator('select[name="folder"]').boundingBox())!.width).toBeLessThanOrEqual(
			448
		);
	});

	const found: AxeFinding[] = [];
	await test.step('axe on two settings tabs at 390 and 1440 px', async () => {
		for (const width of [390, 1440]) {
			await page.setViewportSize({ width, height: width > 600 ? 900 : 844 });
			for (const path of ['/settings/connections', '/settings/skills']) {
				await page.goto(path, { waitUntil: 'networkidle' });
				// On a phone nothing scrolls sideways, and the fields take the column.
				if (width === 390) {
					await expect
						.poll(() => page.evaluate(() => document.documentElement.scrollWidth))
						.toBeLessThanOrEqual(await usableWidth(page));
				}
				found.push(...(await axeFindings(page, `${path} at ${width}`)));
			}
		}
		expect(found, describeFindings(found)).toEqual([]);
	});
});
