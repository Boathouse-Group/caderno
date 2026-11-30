import type { Page } from '@playwright/test';
import { expect, test } from './helpers/test';
import { axeFindings, describeFindings } from './helpers/axe';
import { usableWidth } from './helpers/layout';

/**
 * The comparison page (`/comparar`) on the hosted service: both languages, the footer link and
 * the sitemap, the cards on a phone and the table from 1024 px, the marks and their legend, the
 * prices section from the placeholder pricing file (config/pricing.example.json, set in
 * playwright.config.ts), every footnote marker pointing at its source, and axe. The page without
 * a pricing file is in comparison-without-prices.e2e.ts. See wiki/features/public-site.md.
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
		prices: 'Prices and free plans',
		sources: 'Sources',
		link: 'Comparison',
		marker: /^Source [CNMOAG]\d+$/,
		read: 'Read on 30 November 2026.',
		readPrices: 'Read on 1 January 2026.',
		vatApp: 'VAT included',
		storageApp: 'Up to 30 notes. 5 more notes for each friend who joins, up to 40',
		rows: ['In Claude', 'In ChatGPT', 'What the assistant can do'],
		marks: { same: /^Same as .+\.$/, partly: 'Partly.', no: 'No.' },
		legend: /^\s*Works like .+ for this line\.$/,
		checkedOn: '1 January 2026',
		month: ['€0 a month', '€0 a month', '€0 a month', '$0 a month'],
		vatUnstated: 'The page does not say whether VAT is included.',
		testTitle: 'Test in ChatGPT, Free plan'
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
		prices: 'Preços e planos gratuitos',
		sources: 'Fontes',
		link: 'Comparação',
		marker: /^Fonte [CNMOAG]\d+$/,
		read: 'Lido a 30 de novembro de 2026.',
		readPrices: 'Lido a 1 de janeiro de 2026.',
		vatApp: 'IVA incluído',
		storageApp: 'Até 30 notas. Mais 5 notas por cada amigo que entra, até 40',
		rows: ['No Claude', 'No ChatGPT', 'O que o assistente pode fazer'],
		marks: { same: /^Igual ao .+\.$/, partly: 'Em parte.', no: 'Não.' },
		legend: /^\s*Funciona como o .+ nesta linha\.$/,
		checkedOn: '1 de janeiro de 2026',
		month: ['0 € por mês', '0 € por mês', '0 € por mês', '0 US$ por mês'],
		vatUnstated: 'A página não diz se o IVA está incluído.',
		testTitle: 'Teste no ChatGPT, plano Free'
	}
] as const;

/** The marks of the other products' cells, row by row, in the order of the page. */
const MARKS = [
	['same', 'no', 'no'],
	['same', 'same', 'no'],
	['same', 'partly', 'partly'],
	['same', 'partly', 'partly'],
	['no', 'no', 'no'],
	['no', 'partly', 'no'],
	['no', 'no', 'no'],
	['partly', 'no', 'partly'],
	['same', 'no', 'no']
] as const;

const OTHERS = ['Notion', 'OneNote', 'Obsidian'];

const WIDTHS = [
	{ width: 390, height: 844 },
	{ width: 1440, height: 900 }
];

/** A cell's text at its start, before its footnote markers; any space matches a no-break one. */
function markerless(text: string): RegExp {
	const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
	return new RegExp(`^\\s*${escaped}`);
}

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
			language.prices,
			language.sources
		]);
		await expect(page.getByTestId('compare-row')).toHaveCount(9);
		// Each card lists the four products, the app first.
		const rows = page.getByTestId('compare-row');
		for (const [i, label] of language.rows.entries()) {
			await expect(rows.nth(i).getByRole('heading', { level: 3 })).toHaveText(label);
		}
		const appName = (await rows.first().locator('dt').first().textContent())!.trim();
		expect(OTHERS).not.toContain(appName);
		for (let i = 0; i < 9; i++) {
			await expect(rows.nth(i).locator('dt')).toHaveText([appName, ...OTHERS]);
		}

		// The legend, above the first table, shows the three marks with their meaning.
		const legend = page.getByTestId('compare-legend');
		await expect(legend.locator('li')).toHaveCount(3);
		await expect(legend.locator('li').first()).toHaveText(language.legend);
		await expect(legend.locator('svg[aria-hidden="true"]')).toHaveCount(3);
		const legendBox = await legend.boundingBox();
		const firstRow = await rows.first().boundingBox();
		expect(legendBox!.y).toBeLessThan(firstRow!.y);

		// Every other product's cell starts with its mark, a hidden shape and its text for screen
		// readers; the app's cells have none.
		for (let i = 0; i < 9; i++) {
			const cells = rows.nth(i).locator('dd');
			await expect(cells.first().getByTestId('compare-mark')).toHaveCount(0);
			for (let j = 0; j < 3; j++) {
				const mark = cells.nth(j + 1).getByTestId('compare-mark');
				const kind = MARKS[i][j];
				await expect(mark, `row ${i + 1}, ${OTHERS[j]}`).toHaveCount(1);
				await expect(mark.locator(`svg[aria-hidden="true"][data-mark="${kind}"]`)).toHaveCount(1);
				await expect(mark.locator('.sr-only')).toHaveText(language.marks[kind]);
			}
		}

		// The prices section: the date the prices were read, seven rows of four products, the
		// amounts formatted for the language, and no marks.
		const prices = page.getByTestId('compare-prices');
		await expect(prices).toContainText(language.checkedOn);
		const priceRows = prices.getByTestId('compare-price-row');
		await expect(priceRows).toHaveCount(7);
		for (const row of await priceRows.all()) {
			await expect(row.locator('dt')).toHaveText([appName, ...OTHERS]);
		}
		await expect(priceRows.nth(1).locator('dd')).toHaveText(language.month.map(markerless));
		await expect(priceRows.nth(3).locator('dd').first()).toHaveText(language.vatApp);
		await expect(priceRows.nth(3).locator('dd').nth(1)).toHaveText(
			markerless(language.vatUnstated)
		);
		// The app's storage cell says what the pricing page says, extra notes per invitation included.
		await expect(priceRows.nth(4).locator('dd').first()).toHaveText(language.storageApp);
		await expect(prices.getByTestId('compare-mark')).toHaveCount(0);

		// The lead links the list of sources, and every marker the entry of its source.
		await expect(page.locator('h1 + p a[href="#sources"]')).toHaveCount(1);
		await expect(page.locator('#sources')).toBeAttached();
		const markers = page.getByTestId('compare-marker');
		expect(await markers.count()).toBeGreaterThan(30);
		const targets = new Set<string>();
		for (const marker of await markers.all()) {
			await expect(marker).toHaveAccessibleName(language.marker);
			const href = (await marker.getAttribute('href'))!;
			expect(href).toMatch(/^#source-[cnmoag]\d+$/);
			await expect(page.locator(`#sources ${href}`), href).toHaveCount(1);
			targets.add(href);
		}
		// Every source in the list is cited at least once.
		// The price sources show the date the prices were read; the others, the day of the check.
		const entries = page.locator('#sources li[id^="source-"]');
		expect(await entries.count()).toBe(targets.size);
		for (const entry of await entries.all()) {
			const id = (await entry.getAttribute('id'))!;
			const priced = ['n18', 'm14', 'm15', 'o7', 'o8'].includes(id.replace('source-', ''));
			await expect(entry, id).toContainText(priced ? language.readPrices : language.read);
			await expect(entry.getByRole('link').first()).toHaveAttribute('href', /^https:\/\//);
		}
		// The app's own facts point at the public wiki; the Obsidian list names the seven sources
		// cited with the prices section (O8 only there); Claude and ChatGPT have their own groups.
		for (const link of await page.getByTestId('compare-sources-app').getByRole('link').all()) {
			await expect(link).toHaveAttribute(
				'href',
				/^https:\/\/github\.com\/Boathouse-Group\/caderno\/blob\/main\/wiki\/features\/[a-z-]+\.md$/
			);
		}
		// The owner's ChatGPT test (C9) has its title in the page's language.
		await expect(page.locator('#source-c9 a')).toHaveText(language.testTitle);
		await expect(page.getByTestId('compare-sources-obsidian').locator('li')).toHaveCount(7);
		await expect(page.getByTestId('compare-sources-claude').locator('li')).toHaveCount(4);
		await expect(page.getByTestId('compare-sources-chatgpt').locator('li')).toHaveCount(2);

		// No images of other products: every drawing on the page is a hidden mark.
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
