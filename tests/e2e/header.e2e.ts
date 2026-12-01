import { expect, test, type Page } from './helpers/test';
import { signIn } from './helpers/flows';

/**
 * One header on every page (decision 0072): the public site and the app, signed in and signed
 * out, have the same header, of the same height, ending in the same logo line with no grey
 * separator, and its row has the edges of the page's content. Only the items change.
 */

const WIDTHS = [390, 1440];

/** Row (44 px) with 12 px above and below it, then the 24 px logo line. */
const HEIGHT = 92;

interface Edges {
	left: number;
	width: number;
	padding: string;
}

interface HeaderLook {
	screen: number;
	gutter: string;
	height: number;
	border: string;
	rowBorder: string;
	lines: number;
	line: { hidden: string | null; left: number; width: number; top: number; bottom: number };
	row: Edges;
	/** The first element of the page capped at the content's maximum width, if it has one. */
	content: Edges | null;
	footer: Edges;
}

function look(page: Page): Promise<HeaderLook> {
	return page.evaluate(() => {
		const edges = (el: Element) => {
			const box = el.getBoundingClientRect();
			return { left: box.left, width: box.width, padding: getComputedStyle(el).paddingLeft };
		};
		const header = document.querySelector('[data-testid="site-header"]')!;
		const row = header.querySelector('[data-testid="site-header-row"]')!;
		const lines = header.querySelectorAll('[data-testid="logo-line"]');
		const top = header.getBoundingClientRect();
		const line = lines[0]?.getBoundingClientRect();
		const content = [...document.querySelectorAll('#main *')].find(
			(el) => getComputedStyle(el).maxWidth === '1280px'
		);
		return {
			// The width the page lays out in: the viewport less the scrollbar's reserved room.
			screen: document.documentElement.getBoundingClientRect().width,
			gutter: getComputedStyle(document.documentElement).scrollbarGutter,
			height: top.height,
			border: getComputedStyle(header).borderBottomWidth,
			rowBorder: getComputedStyle(row).borderBottomWidth,
			lines: lines.length,
			line: {
				hidden: lines[0]?.getAttribute('aria-hidden') ?? null,
				left: line?.left ?? NaN,
				width: line?.width ?? NaN,
				top: (line?.top ?? NaN) - top.top,
				bottom: (line?.bottom ?? NaN) - top.bottom
			},
			row: edges(row),
			content: content ? edges(content) : null,
			footer: edges(document.querySelector('footer > div')!)
		};
	});
}

/** The page at its new width: polled, since the layout and the stylesheet can still settle. */
async function settledLook(page: Page, path: string, width: number): Promise<HeaderLook> {
	await page.goto(path, { waitUntil: 'networkidle' });
	await expect
		.poll(
			async () => {
				const now = await look(page);
				return Math.abs(now.row.width - Math.min(now.screen, 1280)) <= 1;
			},
			{ message: `${path} at ${width} px` }
		)
		.toBe(true);
	return look(page);
}

function expectAligned(label: string, row: Edges, other: Edges) {
	expect(Math.abs(row.left - other.left), `${label}: left edge`).toBeLessThanOrEqual(1);
	expect(Math.abs(row.width - other.width), `${label}: width`).toBeLessThanOrEqual(1);
	expect(row.padding, `${label}: padding`).toBe(other.padding);
}

test('one header on every page, signed in or not, at 390 and 1440 px', async ({ page }) => {
	test.setTimeout(180_000);
	const seen = new Map<number, { label: string; look: HeaderLook }[]>(WIDTHS.map((w) => [w, []]));

	for (const width of WIDTHS) {
		await page.setViewportSize({ width, height: 900 });
		for (const path of ['/', '/precos', '/login']) {
			seen.get(width)!.push({
				label: `signed out ${path}`,
				look: await settledLook(page, path, width)
			});
		}
	}

	await signIn(page, `e2e-one-header-${Date.now()}@example.test`);
	for (const width of WIDTHS) {
		await page.setViewportSize({ width, height: 900 });
		for (const path of ['/', '/notes', '/settings/connections']) {
			seen.get(width)!.push({
				label: `signed in ${path}`,
				look: await settledLook(page, path, width)
			});
		}
	}

	for (const width of WIDTHS) {
		await test.step(`the same header everywhere at ${width} px`, () => {
			const looks = seen.get(width)!;
			const first = looks[0].look;
			for (const { label, look } of looks) {
				const at = `${label} at ${width} px`;
				// The scrollbar's room is kept, so a short page is as wide as a long one.
				expect(look.gutter, at).toBe('stable');
				// The same height, and no grey separator.
				expect(Math.abs(look.height - HEIGHT), `${at}: height ${look.height}`).toBeLessThanOrEqual(
					1
				);
				expect(Math.abs(look.height - first.height), `${at}: height`).toBeLessThanOrEqual(1);
				expect(look.border, at).toBe('0px');
				expect(look.rowBorder, at).toBe('0px');
				// One logo line, decorative, the width of the screen, closing the header at the same
				// place: 12 px under the row.
				expect(look.lines, at).toBe(1);
				expect(look.line.hidden, at).toBe('true');
				expect(look.line.left, at).toBeLessThanOrEqual(0.5);
				expect(Math.abs(look.line.width - look.screen), `${at}: line width`).toBeLessThanOrEqual(1);
				expect(Math.abs(look.line.top - first.line.top), `${at}: line top`).toBeLessThanOrEqual(1);
				expect(Math.abs(look.line.top - (HEIGHT - 24)), `${at}: line top`).toBeLessThanOrEqual(1);
				expect(Math.abs(look.line.bottom), `${at}: line bottom`).toBeLessThanOrEqual(1);
				// The header's row has the edges of the content and of the footer.
				expect(Math.abs(look.row.width - Math.min(look.screen, 1280)), at).toBeLessThanOrEqual(1);
				expectAligned(`${at}, footer`, look.row, look.footer);
				if (look.content) expectAligned(`${at}, content`, look.row, look.content);
			}
			// The homepage and the notebook have content at the maximum width to compare with.
			for (const label of ['signed out /', 'signed in /', 'signed in /notes']) {
				expect(
					looks.find((l) => l.label === label)!.look.content,
					`${label} at ${width} px`
				).not.toBeNull();
			}
		});
	}
});

test('on a phone the signed-out header keeps one line, with the rest in the same menu', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/', { waitUntil: 'networkidle' });
	const header = page.getByTestId('site-header');
	const nav = header.getByRole('navigation', { name: 'Main' });
	const logo = header.getByRole('link', { name: /home$/ });
	const signIn = nav.getByRole('link', { name: 'Sign in' });
	const menu = nav.getByRole('button', { name: 'Menu' });

	await test.step('one line: the logo, Sign in and the menu', async () => {
		for (const item of [logo, signIn, menu]) await expect(item).toBeVisible();
		const middle = async (item: typeof logo) => {
			const box = (await item.boundingBox())!;
			return box.y + box.height / 2;
		};
		const row = await middle(logo);
		for (const item of [signIn, menu]) {
			expect(Math.abs((await middle(item)) - row)).toBeLessThan(8);
		}
		await expect(nav.getByRole('link', { name: 'Pricing' })).toHaveCount(0);
		// The language switch is in the footer, never in the header.
		await expect(header.getByRole('navigation', { name: 'Language' })).toHaveCount(0);
	});

	await test.step('Pricing opens from the menu, without the language', async () => {
		await menu.click();
		await expect(menu).toHaveAttribute('aria-expanded', 'true');
		await expect(nav.getByRole('link', { name: 'Pricing' })).toBeVisible();
		await expect(header.getByRole('navigation', { name: 'Language' })).toHaveCount(0);
		await page.keyboard.press('Escape');
		await expect(menu).toHaveAttribute('aria-expanded', 'false');
		await expect(menu).toBeFocused();
		await menu.click();
		await nav.getByRole('link', { name: 'Pricing' }).click();
		await expect(page).toHaveURL(/\/precos$/);
		await expect(menu).toHaveAttribute('aria-expanded', 'false');
	});

	await test.step('on a wide screen every item is in the row and there is no menu', async () => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await expect(menu).toBeHidden();
		await expect(nav.getByRole('link', { name: 'Pricing' })).toBeVisible();
		await expect(signIn).toBeVisible();
		await expect(header.getByRole('navigation', { name: 'Language' })).toHaveCount(0);
		await expect(
			page.getByRole('contentinfo').getByRole('navigation', { name: 'Language' })
		).toBeVisible();
	});
});
