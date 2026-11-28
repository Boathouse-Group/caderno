import type { Page } from '@playwright/test';
import { loadEnv } from 'vite';
import { expect, test } from './helpers/test';
import { axeFindings, describeFindings } from './helpers/axe';

/**
 * The link to the source code in the footer of every page: the configured PUBLIC_SOURCE_URL,
 * the GitHub mark when that address is on GitHub, a name in both languages, a 44 px target and
 * a fixed 24 px mark. See wiki/features/public-site.md.
 */

/** The address the app is configured with: the environment, then `.env`, then the default. */
const SOURCE_URL =
	process.env.PUBLIC_SOURCE_URL ??
	loadEnv('development', process.cwd(), '').PUBLIC_SOURCE_URL ??
	'https://github.com/Boathouse-Group/caderno';
const ON_GITHUB = new URL(SOURCE_URL).hostname === 'github.com';

const NAMES = {
	en: { github: 'Source code on GitHub', other: 'Source code' },
	'pt-pt': { github: 'Código-fonte no GitHub', other: 'Código-fonte' }
} as const;

/** A page of each footer: the full one on the public site, the short one inside the app. */
const PAGES: [path: string, footer: 'full' | 'short'][] = [
	['/', 'full'],
	['/precos', 'full'],
	['/self-hosted', 'full'],
	['/login', 'short']
];

const VIEWPORTS = [
	{ width: 1440, height: 900 },
	{ width: 390, height: 844 }
];

function sourceLink(page: Page) {
	return page.getByTestId('site-footer-source');
}

for (const locale of ['en', 'pt-pt'] as const) {
	test(`every footer links the configured source, named in ${locale}`, async ({
		page,
		context,
		baseURL
	}) => {
		await context.addCookies([{ name: 'PARAGLIDE_LOCALE', value: locale, url: baseURL! }]);
		const name = ON_GITHUB ? NAMES[locale].github : NAMES[locale].other;
		for (const [path, footer] of PAGES) {
			await page.goto(path, { waitUntil: 'networkidle' });
			const links = page.locator('footer').getByRole('link', { name, exact: true });
			await expect(links, path).toHaveCount(1);
			await expect(links, path).toHaveAttribute('href', SOURCE_URL);
			await expect(sourceLink(page), path).toHaveCount(1);
			await expect(page.getByTestId('site-footer-short'), path).toHaveCount(
				footer === 'short' ? 1 : 0
			);
			// The full footer's link keeps its words, the short one's is the mark alone.
			if (footer === 'full') await expect(sourceLink(page)).toContainText(NAMES[locale].other);
			else await expect(sourceLink(page)).toHaveText('');
			const mark = page.getByTestId(
				ON_GITHUB ? 'site-footer-source-github' : 'site-footer-source-code'
			);
			await expect(mark, path).toHaveCount(1);
			await expect(page.getByTestId('site-footer-source-code')).toHaveCount(ON_GITHUB ? 0 : 1);
		}
	});
}

test('the mark is one colour, the text colour', async ({ page }) => {
	test.skip(!ON_GITHUB, 'the GitHub mark is shown only for a GitHub address');
	await page.goto('/precos', { waitUntil: 'networkidle' });
	const colours = await page.getByTestId('site-footer-source-github').evaluate((svg) => {
		const link = svg.closest('a')!;
		const style = getComputedStyle(svg);
		return {
			fill: style.fill,
			text: getComputedStyle(link).color,
			paths: svg.querySelectorAll('path').length,
			filter: style.filter,
			effects: svg.querySelectorAll('filter, linearGradient, radialGradient').length
		};
	});
	expect(colours.fill).toBe(colours.text);
	expect(colours.paths).toBe(1);
	expect(colours.filter).toBe('none');
	expect(colours.effects).toBe(0);
});

for (const viewport of VIEWPORTS) {
	test(`the link fits the footer at ${viewport.width} px, with a fixed mark and a 44 px target`, async ({
		page
	}) => {
		await page.setViewportSize(viewport);
		for (const [path] of PAGES) {
			await page.goto(path, { waitUntil: 'networkidle' });
			const link = sourceLink(page);
			await link.scrollIntoViewIfNeeded();
			const box = (await link.boundingBox())!;
			expect(box.height, path).toBeGreaterThanOrEqual(44);
			expect(box.width, path).toBeGreaterThanOrEqual(44);
			const mark = page
				.getByTestId(ON_GITHUB ? 'site-footer-source-github' : 'site-footer-source-code')
				.first();
			const markBox = (await mark.boundingBox())!;
			expect([markBox.width, markBox.height], path).toEqual([24, 24]);
			// Inside the viewport, and the page does not scroll sideways.
			expect(box.x, path).toBeGreaterThanOrEqual(0);
			expect(box.x + box.width, path).toBeLessThanOrEqual(viewport.width);
			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth
			);
			expect(overflow, path).toBeLessThanOrEqual(0);
		}
	});

	test(`a page with the footer passes axe at ${viewport.width} px`, async ({
		page,
		context,
		baseURL
	}) => {
		await context.addCookies([{ name: 'PARAGLIDE_LOCALE', value: 'pt-pt', url: baseURL! }]);
		await page.setViewportSize(viewport);
		const found = [];
		for (const [path] of PAGES) {
			await page.goto(path, { waitUntil: 'networkidle' });
			found.push(...(await axeFindings(page, `${path} ${viewport.width}`)));
		}
		expect(found, describeFindings(found)).toEqual([]);
	});
}
