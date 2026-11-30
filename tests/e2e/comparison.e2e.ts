import type { Page } from '@playwright/test';
import { expect, test } from './helpers/test';
import { axeFindings, describeFindings } from './helpers/axe';
import { usableWidth } from './helpers/layout';

/**
 * The comparison page (`/comparar`) on the hosted service: both languages, the footer link and
 * the sitemap, the cards on a phone and the table from 1024 px, every footnote marker pointing
 * at its source, and axe. See wiki/features/public-site.md.
 */

const LANGUAGES = [
	{
		locale: 'en',
		lang: 'en',
		h1: /next to Notion, OneNote and Obsidian\.$/,
		topics: [
			'Use from an AI assistant',
			'You and your assistant on the same notes',
			'Built-in skills'
		],
		sources: 'Sources',
		link: 'Comparison',
		marker: /^Source [CNMO]\d+$/,
		read: 'Read on 30 November 2026.'
	},
	{
		locale: 'pt-pt',
		lang: 'pt-PT',
		h1: /^O .+ ao lado do Notion, do OneNote e do Obsidian\.$/,
		topics: [
			'Usar a partir de um assistente de IA',
			'Tu e o teu assistente nas mesmas notas',
			'Skills incluídas'
		],
		sources: 'Fontes',
		link: 'Comparação',
		marker: /^Fonte [CNMO]\d+$/,
		read: 'Lido a 30 de novembro de 2026.'
	}
] as const;

const OTHERS = ['Notion', 'OneNote', 'Obsidian'];

const WIDTHS = [
	{ width: 390, height: 844 },
	{ width: 1440, height: 900 }
];

async function inLanguage(page: Page, locale: string, baseURL: string): Promise<void> {
	await page.context().addCookies([{ name: 'PARAGLIDE_LOCALE', value: locale, url: baseURL }]);
}

for (const language of LANGUAGES) {
	test(`the comparison opens in ${language.locale} with three topics and its sources`, async ({
		page,
		baseURL
	}) => {
		await inLanguage(page, language.locale, baseURL!);
		const response = await page.goto('/comparar', { waitUntil: 'networkidle' });
		expect(response?.status()).toBe(200);
		await expect(page.locator('html')).toHaveAttribute('lang', language.lang);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(language.h1);
		// The page's own sections; the footer's column titles are headings too.
		await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText([
			...language.topics,
			language.sources
		]);
		await expect(page.getByTestId('compare-row')).toHaveCount(9);

		// Each card lists the four products, the app first.
		const rows = page.getByTestId('compare-row');
		const appName = (await rows.first().locator('dt').first().textContent())!.trim();
		expect(OTHERS).not.toContain(appName);
		for (let i = 0; i < 9; i++) {
			await expect(rows.nth(i).locator('dt')).toHaveText([appName, ...OTHERS]);
		}

		// The lead links the list of sources, and every marker the entry of its source.
		await expect(page.locator('h1 + p a[href="#sources"]')).toHaveCount(1);
		await expect(page.locator('#sources')).toBeAttached();
		const markers = page.getByTestId('compare-marker');
		expect(await markers.count()).toBeGreaterThan(30);
		const targets = new Set<string>();
		for (const marker of await markers.all()) {
			await expect(marker).toHaveAccessibleName(language.marker);
			const href = (await marker.getAttribute('href'))!;
			expect(href).toMatch(/^#source-[cnmo]\d+$/);
			await expect(page.locator(`#sources ${href}`), href).toHaveCount(1);
			targets.add(href);
		}
		// Every source in the list is cited at least once.
		const entries = page.locator('#sources li[id^="source-"]');
		expect(await entries.count()).toBe(targets.size);
		for (const entry of await entries.all()) {
			await expect(entry).toContainText(language.read);
			await expect(entry.getByRole('link').first()).toHaveAttribute('href', /^https:\/\//);
		}
		// The app's own facts point at the public wiki; the Obsidian list names the seven sources read.
		for (const link of await page.getByTestId('compare-sources-app').getByRole('link').all()) {
			await expect(link).toHaveAttribute(
				'href',
				/^https:\/\/github\.com\/Boathouse-Group\/caderno\/blob\/main\/wiki\/features\/[a-z-]+\.md$/
			);
		}
		await expect(page.getByTestId('compare-sources-obsidian').locator('li')).toHaveCount(7);

		// No prices and no images of other products.
		await expect(page.getByRole('main')).not.toContainText(/€|\$/);
		await expect(page.getByRole('main').locator('img, svg:not([aria-hidden="true"])')).toHaveCount(
			0
		);

		// The call to action opens the notebook.
		await expect(
			page.getByRole('main').getByRole('link', {
				name: language.locale === 'en' ? 'Open my notebook' : 'Abrir o meu caderno'
			})
		).toHaveAttribute('href', '/login');
	});

	test(`the footer's Product column reaches the comparison in ${language.locale}`, async ({
		page,
		baseURL
	}) => {
		await inLanguage(page, language.locale, baseURL!);
		await page.goto('/', { waitUntil: 'networkidle' });
		const link = page.getByRole('contentinfo').getByRole('link', { name: language.link });
		await expect(link).toHaveAttribute('href', '/comparar');
		await link.click();
		await expect(page).toHaveURL(/\/comparar$/);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(language.h1);
	});
}

test('the comparison is in the sitemap', async ({ request }) => {
	const sitemap = await (await request.get('/sitemap.xml')).text();
	const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
	expect(paths).toContain('/comparar');
});

for (const size of WIDTHS) {
	test(`at ${size.width} px the comparison fits the width and passes axe`, async ({
		page,
		baseURL
	}) => {
		await page.setViewportSize(size);
		const header = page.getByTestId('compare-header').first();
		const row = page.getByTestId('compare-row').first();
		for (const language of LANGUAGES) {
			await inLanguage(page, language.locale, baseURL!);
			await page.goto('/comparar', { waitUntil: 'networkidle' });
			const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
			expect(scroll, language.locale).toBeLessThanOrEqual(Math.ceil(await usableWidth(page)));

			if (size.width < 1024) {
				// One card per row: the label on top, the products' names shown above their text.
				await expect(header).toBeHidden();
				await expect(row.locator('dt').first()).toBeVisible();
				const label = await row.getByRole('heading', { level: 3 }).boundingBox();
				const first = await row.locator('dd').first().boundingBox();
				expect(first!.y).toBeGreaterThan(label!.y);
			} else {
				// A table: the names in the header row, hidden in the cards, five columns in line.
				await expect(header).toBeVisible();
				const names = header.locator(':scope > span');
				await expect(names).toHaveCount(5);
				for (const dt of await row.locator('dt').all()) {
					expect(await dt.evaluate((el) => el.getBoundingClientRect().width)).toBeLessThanOrEqual(
						1
					);
				}
				const cells = row.locator('dl > div');
				for (let i = 0; i < 4; i++) {
					const name = await names.nth(i + 1).boundingBox();
					const cell = await cells.nth(i).boundingBox();
					expect(Math.abs(name!.x - cell!.x), `column ${i + 2}`).toBeLessThanOrEqual(1);
				}
			}

			const found = await axeFindings(page, `/comparar ${language.locale} ${size.width} px`);
			expect(found, describeFindings(found)).toEqual([]);
		}
	});
}
