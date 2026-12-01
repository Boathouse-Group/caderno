import { expect, test, type Page } from './helpers/test';
import { axeFindings, describeFindings, type AxeFinding } from './helpers/axe';
import { CallbackServer } from './helpers/callback-server';
import { createTokenInUi, signIn } from './helpers/flows';
import { BrowserOAuthProvider, connectWithToken, startAuthorization } from './helpers/mcp-client';

/**
 * Reading a note: the type size, list markers, task lists and Mermaid diagrams on a phone.
 * Screenshots at 1440 and 390 px of a note, a settings page, the consent page, a public page
 * and a legal page go to the test output.
 */

const NOTE = '/notes/Leitura/Guia.md';
const content = [
	'# Guia da casa',
	'',
	'Um parágrafo com texto corrido, para ver o tamanho da letra e a altura da linha numa nota.',
	'Continua aqui, com uma segunda frase um pouco mais longa do que a primeira.',
	'',
	'## Compras',
	'',
	'- Pão',
	'- Fruta da época',
	'  - Maçãs',
	'- Café',
	'',
	'### Na mercearia',
	'',
	'Só o que falta.',
	'',
	'## Passos',
	'',
	'1. Abrir a porta',
	'2. Ligar a luz',
	'3. Fechar a janela',
	'',
	'## Tarefas',
	'',
	'- [x] Pagar a água',
	'- [ ] Marcar o canalizador',
	'',
	'## Diagrama',
	'',
	'```mermaid',
	'graph LR',
	'  A[Ideia inicial] --> B[Planear as obras]',
	'  B --> C[Pedir orçamentos]',
	'  C --> D[Escolher a empresa]',
	'  D --> E[Começar as obras]',
	'```',
	''
].join('\n');

const WIDTHS = [1440, 390] as const;

const callbacks = new CallbackServer(31688);
test.beforeAll(() => callbacks.start());
test.afterAll(() => callbacks.stop());

/**
 * Inside the app: the brand, the tagline, the legal links, the source link and the language
 * switch, nothing else.
 */
async function expectShortFooter(page: Page) {
	const footer = page.getByRole('contentinfo');
	await expect(footer).toHaveAttribute('data-testid', 'site-footer-short');
	await expect(footer.getByTestId('site-footer-tagline')).toHaveText(
		'Um projeto open source da Boathouse Group'
	);
	// The languages wait in the switch's closed list.
	await expect(
		footer.locator('a:not([data-testid="site-footer-source"])').filter({ visible: true })
	).toHaveText(['Privacidade', 'Termos']);
	// The source link is the mark alone, after the legal links.
	await expect(footer.getByTestId('site-footer-source')).toBeVisible();
	await expect(
		footer.getByRole('navigation', { name: 'Língua' }).getByTestId('locale-switch-button')
	).toHaveText('Português');
}

/** On the public site: every link, with "Self-hosted" kept in English in pt-PT. */
async function expectFullFooter(page: Page) {
	const footer = page.getByRole('contentinfo');
	await expect(footer).not.toHaveAttribute('data-testid', 'site-footer-short');
	await expect(footer.getByTestId('site-footer-tagline')).toHaveText(
		'Um projeto open source da Boathouse Group'
	);
	await expect(footer.getByRole('link', { name: 'Self-hosted', exact: true })).toBeVisible();
	await expect(footer.getByRole('link', { name: 'Termos' })).toBeVisible();
	await expect(
		footer.getByRole('navigation', { name: 'Língua' }).getByTestId('locale-switch-button')
	).toHaveText('Português');
}

async function shot(page: Page, name: string, width: number) {
	await page.screenshot({ path: test.info().outputPath(`${name}-${width}.png`), fullPage: true });
}

test('a note reads at 15 px in one typeface, with bullets, task lists and wide diagrams', async ({
	page,
	baseURL
}) => {
	test.setTimeout(240_000);
	await signIn(page, `e2e-reading-${Date.now()}@example.test`);
	const serverUrl = new URL('/mcp', baseURL);
	const client = await connectWithToken(serverUrl, await createTokenInUi(page, 'R'));
	await client.callTool({ name: 'write_note', arguments: { path: 'Leitura/Guia.md', content } });
	await client.close();
	// The screens are checked in Portuguese, the language most people read them in.
	await page.context().addCookies([{ name: 'PARAGLIDE_LOCALE', value: 'pt-pt', url: baseURL! }]);

	const found: AxeFinding[] = [];
	for (const width of WIDTHS) {
		await test.step(`the note at ${width} px`, async () => {
			await page.setViewportSize({ width, height: width > 600 ? 900 : 844 });
			await page.goto(NOTE, { waitUntil: 'networkidle' });
			const note = page.getByTestId('note-content');
			const diagram = note.locator('.mermaid-diagram');
			await expect(diagram.locator('svg')).toBeVisible();

			const look = await note.evaluate((el) => {
				const style = (node: Element, pseudo?: string) => getComputedStyle(node, pseudo);
				const p = style(el.querySelector('p')!);
				const bullet = el.querySelector('ul:not(.contains-task-list) > li')!;
				const tasks = [...el.querySelectorAll('li.task-list-item')];
				return {
					fontSize: Number.parseFloat(p.fontSize),
					lineHeight: Number.parseFloat(p.lineHeight) / Number.parseFloat(p.fontSize),
					width: el.getBoundingClientRect().width,
					column: el.closest('article')!.getBoundingClientRect().width,
					bullet: style(bullet, '::marker').color,
					bulletType: style(bullet).listStyleType,
					tasks: tasks.map((li) => style(li).listStyleType),
					checkbox: tasks.map((li) => li.querySelector('input[type="checkbox"]') !== null)
				};
			});
			// 15 px at every width with a line height of 1.6, so long notes fit (decision 0062);
			// from 1024 px the text takes the whole note column (decision 0063), below it 715 px at most.
			expect(look.fontSize).toBe(15);
			expect(look.lineHeight).toBeCloseTo(1.6, 2);
			if (width >= 1024) expect(look.width).toBe(look.column);
			else expect(look.width).toBeLessThanOrEqual(715);
			// Bullets in the tertiary text colour (6.4:1 on white); task items show their checkbox
			// and no bullet.
			expect(look.bullet).toBe('rgb(90, 95, 107)');
			expect(look.bulletType).toBe('disc');
			expect(look.tasks).toEqual(['none', 'none']);
			expect(look.checkbox).toEqual([true, true]);

			// One typeface inside the note: the title, the text and every heading are DM Sans, the
			// headings told apart by size and weight.
			const type = await page.evaluate(() => {
				const of = (selector: string) =>
					[...document.querySelectorAll(selector)].map((el) => {
						const s = getComputedStyle(el);
						return { family: s.fontFamily, weight: Number(s.fontWeight), size: s.fontSize };
					});
				return {
					title: of('[data-testid="note-title"]'),
					text: of('[data-testid="note-content"] p'),
					h2: of('[data-testid="note-content"] h2'),
					h3: of('[data-testid="note-content"] h3')
				};
			});
			expect(type.title).toHaveLength(1);
			expect(type.h2).toHaveLength(4);
			expect(type.h3).toHaveLength(1);
			for (const el of [...type.title, ...type.text, ...type.h2, ...type.h3]) {
				expect(el.family).toMatch(/^"DM Sans Variable"/);
			}
			const size = (el: { size: string }) => Number.parseFloat(el.size);
			expect(type.h2[0].weight).toBe(700);
			expect(type.h3[0].weight).toBe(600);
			expect(size(type.title[0])).toBeGreaterThan(size(type.h2[0]));
			expect(size(type.h2[0])).toBeGreaterThan(size(type.h3[0]));
			expect(size(type.h3[0])).toBeGreaterThan(look.fontSize);

			// The diagram keeps its natural size: its text is as large as Mermaid draws it.
			await shot(page, 'note', width);
			const svg = await diagram.locator('svg').evaluate((s) => ({
				width: s.getBoundingClientRect().width,
				natural: Number.parseFloat(s.style.width)
			}));
			expect(Math.abs(svg.width - svg.natural)).toBeLessThan(1);
			const hint = note.locator('.diagram-hint');
			const wide = await diagram.evaluate((d) => d.scrollWidth > d.clientWidth);
			if (wide) {
				// Wider than the box: it scrolls, a keyboard reaches it, and a line says so.
				await expect(diagram).toHaveAttribute('tabindex', '0');
				await expect(hint).toBeVisible();
				await expect(hint).toHaveText(
					'Este diagrama não cabe na página: desliza para o lado para o veres todo.'
				);
				await expect(diagram).toHaveAttribute('aria-describedby', (await hint.getAttribute('id'))!);
				await diagram.focus();
				await page.keyboard.press('ArrowRight');
				await expect.poll(() => diagram.evaluate((d) => d.scrollLeft)).toBeGreaterThan(0);
			} else {
				await expect(hint).toBeHidden();
			}
			// On a phone this diagram is wider than the screen, and the page itself does not scroll.
			if (width < 600) expect(wide).toBe(true);
			expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
				width
			);

			found.push(...(await axeFindings(page, `${NOTE} at ${width}`)));
		});

		await test.step(`the other screens and their footers at ${width} px`, async () => {
			await expectShortFooter(page);
			await page.goto('/settings/connections', { waitUntil: 'networkidle' });
			await expectShortFooter(page);
			// Outside the note, page titles keep Fraunces.
			await expect(page.locator('h1').first()).toHaveCSS('font-family', /^"Fraunces Variable"/);
			await shot(page, 'settings', width);
			const assistant = new BrowserOAuthProvider(callbacks.url, 'Assistente de leitura');
			const url = await startAuthorization(serverUrl, assistant);
			await page.goto(url.href, { waitUntil: 'networkidle' });
			await expect(page).toHaveURL(/\/connect\?/);
			await expectShortFooter(page);
			await shot(page, 'consent', width);
			await page.goto('/precos', { waitUntil: 'networkidle' });
			await expectFullFooter(page);
			await shot(page, 'public', width);
			await page.goto('/privacidade', { waitUntil: 'networkidle' });
			await expectFullFooter(page);
			await expect(page.locator('.prose-note p').first()).toHaveCSS(
				'font-size',
				width > 600 ? '20px' : '19px'
			);
			// A legal page is part of the site: its headings keep Fraunces.
			await expect(page.locator('.prose-note h2').first()).toHaveCSS(
				'font-family',
				/^"Fraunces Variable"/
			);
			await shot(page, 'legal', width);
		});
	}
	expect(found, describeFindings(found)).toEqual([]);
});
