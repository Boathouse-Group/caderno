import type { BrowserContext, Locator, Page } from '@playwright/test';
import { expect, test } from './helpers/test';
import { axeFindings, describeFindings } from './helpers/axe';
import { signUp } from './helpers/flows';
import { usableWidth } from './helpers/layout';
import { existingEmailIds, firstLink, waitForEmail } from './helpers/mailpit';

/** The development CONTACT_EMAIL. */
const CONTACT_EMAIL = 'team@caderno.test';
/** The development SUPPORT_EMAIL, set in the CI environment and in the local `.env.local`. */
const SUPPORT_EMAIL = 'support@caderno.test';

const landings: [path: string, h1: RegExp][] = [
	['/usos/projetos', /without starting from zero/],
	['/usos/trabalho', /leaves a trail/],
	['/equipas', /your team/],
	['/consultores', /One folder per client/],
	['/empresas', /for companies/],
	['/self-hosted', /on your own server/],
	['/precos', /Plans and prices/],
	['/fundadores', /Help us shape/],
	['/convite/not-a-code', /invited you/],
	['/migrar', /Bring your notes/],
	['/voltar', /Pick up where you left off/],
	['/modelos/personal-project', /Personal project/],
	['/modelos/llm-wiki', /LLM Wiki/]
];

/** The assistants with a guide (SITE_GUIDE_CLIENTS), in their order. */
const GUIDES: [name: string, client: string][] = [
	['Claude', 'claude'],
	['ChatGPT', 'chatgpt'],
	['Cursor', 'cursor'],
	['Gemini', 'gemini'],
	['Antigravity', 'antigravity'],
	['GitHub Copilot', 'github-copilot'],
	['Codex', 'codex'],
	['Perplexity', 'perplexity'],
	['Mistral Vibe', 'mistral-vibe'],
	['Terminal coding agents', 'terminal-agents']
];

test('the homepage speaks pt-PT with the validated title and the footer', async ({
	page,
	context,
	baseURL
}) => {
	await context.addCookies([{ name: 'PARAGLIDE_LOCALE', value: 'pt-pt', url: baseURL! }]);
	await page.goto('/', { waitUntil: 'networkidle' });
	// The title holds the sentence for screen readers and a hidden copy with the marks.
	await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName(
		'Tu e o teu assistente, no mesmo caderno.'
	);
	// The marks are markup in the message: the page title gets the plain sentence.
	await expect(page).toHaveTitle(/· Tu e o teu assistente, no mesmo caderno\.$/);
	await expect(
		page.getByRole('heading', { level: 2, name: 'Três passos, numa só linha' })
	).toBeVisible();
	await expect(page.getByTestId('home-demo-line')).toHaveText('a mesma nota, escrita pelos dois');
	await expect(page.getByTestId('site-footer-tagline')).toHaveText(
		'Um projeto open source da Boathouse Group'
	);
	await expect(page.getByTestId('home-demo')).toContainText(
		'Guarda no caderno todas as decisões desta conversa'
	);
	await expect(page.getByTestId('home-demo')).toContainText('Comparação de localizações');
	await page.getByRole('link', { name: 'Ver exemplos' }).click();
	await expect(page.locator('#examples')).toBeInViewport();
});

test('the homepage: its sections, the assistant guides, the examples, the plans and the calls to action', async ({
	page
}) => {
	await page.goto('/', { waitUntil: 'networkidle' });
	const sections = [
		'Works with the assistant you already use',
		'One notebook you both read and edit',
		'For matters that run for weeks',
		'Three steps, on one line',
		'What your assistant does in the notebook',
		'You decide what each assistant sees',
		'Share with the people you work with',
		'Your notes are yours. Always.',
		'Plans',
		'Questions people ask',
		'Try it in your next long conversation.'
	];
	for (const name of sections) {
		// Every section is a landmark named by its heading.
		await expect(page.getByRole('region', { name, exact: true }), name).toBeVisible();
	}

	const guides = page.getByTestId('home-assistants');
	for (const [name, client] of GUIDES) {
		await expect(guides.getByRole('link', { name: new RegExp(`^${name}`) })).toHaveAttribute(
			'href',
			`/ligar/${client}`
		);
	}
	await expect(guides.getByRole('link', { name: 'How the connector works' })).toHaveAttribute(
		'href',
		'/ajuda/conector'
	);

	await expect(page.getByTestId('home-example')).toHaveCount(4);
	// The lead counts the examples the section shows.
	await expect(
		page.getByRole('region', { name: 'For matters that run for weeks', exact: true })
	).toContainText('Here are four requests to an assistant');
	await expect(page.getByTestId('home-example').getByRole('heading', { level: 3 })).toHaveText([
		'Meetings and decisions',
		'Code documentation',
		'A home renovation',
		'A business'
	]);
	await expect(page.getByTestId('home-example').first()).toContainText('Your request');
	await expect(page.getByTestId('home-example').first()).toContainText('The note in the notebook');

	// The development plans configuration has Free, Personal and the team plan; Enterprise always.
	await expect(page.getByTestId('home-plan').getByRole('heading')).toHaveText([
		'Free',
		'Personal',
		'Team',
		'Enterprise'
	]);
	// The team plan is on sale with a trial, so its line offers it.
	await expect(page.getByTestId('home-plan').nth(2)).toContainText('You can try it free.');
	await expect(page.getByTestId('home-plans')).not.toContainText(/\d/);
	await expect(
		page.getByTestId('home-plans').getByRole('link', { name: 'See plans and prices' })
	).toHaveAttribute('href', '/precos');

	const openSource = page.getByTestId('home-open-source');
	await expect(
		openSource.getByRole('link', { name: 'Install it on your own server' })
	).toHaveAttribute('href', '/self-hosted');
	await expect(openSource.getByRole('link', { name: 'See the source code' })).toHaveAttribute(
		'href',
		/^https:\/\//
	);

	// After the hero, the examples, control and privacy, the plans, and at the end.
	const ctas = page.getByTestId('home-cta');
	await expect(ctas).toHaveCount(5);
	for (const cta of await ctas.all()) {
		await expect(cta.getByRole('link', { name: 'Open my notebook' })).toHaveAttribute(
			'href',
			'/login'
		);
	}
	await expect(
		page.getByTestId('home-sharing').getByRole('link', { name: 'More about teams' })
	).toHaveAttribute('href', '/equipas');
});

test('the homepage questions open and close, with and without JavaScript', async ({
	page,
	browser,
	baseURL
}) => {
	await page.goto('/', { waitUntil: 'networkidle' });
	const items = page.getByTestId('home-faq-item');
	await expect(items).toHaveCount(6);
	const answer = page.getByText('You only stop creating new notes.');
	await expect(answer).toBeHidden();
	const question = page.getByText("What happens when I reach the free plan's limit?");
	await question.click();
	await expect(answer).toBeVisible();
	await question.click();
	await expect(answer).toBeHidden();

	const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
	const plain = await context.newPage();
	await plain.goto('/');
	await plain.getByText('Can I install it on my own server?').click();
	await expect(plain.getByText(/The code is open, under the AGPL-3.0 licence/)).toBeVisible();
	// Server-rendered links are relative to the page.
	await expect(plain.getByRole('link', { name: 'See how to install it' })).toHaveAttribute(
		'href',
		/^\.?\/self-hosted$/
	);
	await context.close();
});

test('a homepage question opens and closes with a motion, and at once with reduced motion', async ({
	browser,
	baseURL
}) => {
	for (const reducedMotion of ['no-preference', 'reduce'] as const) {
		const context = await browser.newContext({ baseURL, reducedMotion });
		const page = await context.newPage();
		await page.goto('/', { waitUntil: 'networkidle' });
		const item = page.getByTestId('home-faq-item').filter({ hasText: 'my own server' });
		const answer = item.getByText(/The code is open, under the AGPL-3.0 licence/);
		const closed = (await item.boundingBox())!.height;
		const height = () => item.evaluate((el) => el.getBoundingClientRect().height);
		/**
		 * Clicks the question and reads, in the same task and so before any frame can move or end
		 * a transition: the height, the chevron's CSS transitions, and the answer's box. Chrome
		 * lists no animation of `::details-content` in `getAnimations()`, so the box is read from
		 * its computed style: a transition holds it at its start value until the next frame, and
		 * without one it already has the new state's value.
		 */
		const toggle = () =>
			item.evaluate((details) => {
				const chevron = details.querySelector('summary svg')!;
				details.querySelector('summary')!.click();
				const box = getComputedStyle(details, '::details-content');
				return {
					height: details.getBoundingClientRect().height,
					chevron: chevron
						.getAnimations()
						.filter((animation) => animation instanceof CSSTransition)
						.map((transition) => ({
							property: transition.transitionProperty,
							state: transition.playState,
							ms: Number(transition.effect!.getTiming().duration)
						})),
					answer: {
						blockSize: parseFloat(box.blockSize),
						opacity: box.opacity,
						duration: box.transitionDuration
					}
				};
			});
		const settled = () =>
			item.evaluate(
				(details) =>
					details.querySelector('summary svg')!.getAnimations().length === 0 &&
					getComputedStyle(details, '::details-content').opacity === '1'
			);
		const turning = [{ property: 'rotate', state: 'running', ms: 300 }];

		const opening = await toggle();
		if (reducedMotion === 'reduce') {
			// Fully open in the click's own task. The theme's reduced-motion rule leaves 0.01 ms
			// on the chevron, and the answer's box has no transition.
			expect(opening.height).toBeGreaterThan(closed + 40);
			expect(opening.chevron.filter(({ ms }) => ms >= 1)).toEqual([]);
			expect(opening.answer).toMatchObject({ opacity: '1', duration: '0s' });
			expect(opening.answer.blockSize).toBeGreaterThan(40);
		} else {
			// Open, but every part still where the closed question had it: the chevron turns and
			// the answer grows and fades in over the page transition's time.
			expect(opening.height).toBe(closed);
			expect(opening.chevron).toEqual(turning);
			expect(opening.answer).toEqual({ blockSize: 0, opacity: '0', duration: '0.3s' });
		}
		await expect.poll(height).toBeGreaterThan(closed + 40);
		await expect(answer).toBeVisible();
		await expect.poll(settled).toBe(true);

		const closing = await toggle();
		if (reducedMotion === 'reduce') {
			expect(closing.height).toBe(closed);
			expect(closing.chevron.filter(({ ms }) => ms >= 1)).toEqual([]);
			expect(closing.answer).toEqual({ blockSize: 0, opacity: '0', duration: '0s' });
		} else {
			// Closed, but still fully open: the chevron turns back over the whole time and the
			// answer goes in 40 % of it.
			expect(closing.height).toBeGreaterThan(closed + 40);
			expect(closing.chevron).toEqual(turning);
			// One duration for each of block-size, opacity and content-visibility.
			expect(closing.answer).toMatchObject({ opacity: '1', duration: '0.12s, 0.12s, 0.12s' });
			expect(closing.answer.blockSize).toBeGreaterThan(40);
		}
		await expect.poll(height).toBe(closed);
		// Closed, the answer is out of reach of assistive technology.
		await expect(answer).toBeHidden();
		await context.close();
	}
});

for (const width of [390, 1440]) {
	test(`the homepage passes axe at ${width} px, in pt-PT`, async ({ page, context, baseURL }) => {
		await context.addCookies([{ name: 'PARAGLIDE_LOCALE', value: 'pt-pt', url: baseURL! }]);
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/');
		const found = await axeFindings(page, `/ at ${width} px`);
		expect(found, describeFindings(found)).toEqual([]);
	});
}

const SKY = 'rgb(137, 205, 252)';
const NAVY = 'rgb(18, 62, 134)';
const SUN = 'rgb(247, 205, 58)';
const INK = 'rgb(26, 29, 36)';
const WHITE = 'rgb(255, 255, 255)';

test('the hero: the mini demo sits to the right of the title on a desktop and fits one screen', async ({
	page
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/', { waitUntil: 'networkidle' });
	const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
	const buttons = (await page.getByTestId('home-cta').first().boundingBox())!;
	const demo = (await page.getByTestId('home-demo').boundingBox())!;
	// Beside the title, level with it, and not below the buttons.
	expect(demo.x).toBeGreaterThanOrEqual(title.x + title.width);
	expect(demo.y).toBeLessThan(title.y + title.height);
	expect(demo.y + demo.height).toBeGreaterThan(title.y);
	expect(demo.y).toBeLessThan(buttons.y + buttons.height);
	// The whole hero, the demo and the buttons included, fits a 1440 × 900 screen.
	const hero = (await page.locator('section[aria-labelledby="home-title"]').boundingBox())!;
	expect(hero.y + hero.height).toBeLessThanOrEqual(900);
	await expect(page.getByTestId('home-demo')).toBeInViewport({ ratio: 1 });
	await expect(page.getByTestId('home-demo')).toHaveAccessibleName(
		'Example: a conversation with your assistant and the note it leaves in the notebook'
	);
});

test('the hero on a phone: the mini demo comes after the buttons', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/', { waitUntil: 'networkidle' });
	const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
	const buttons = (await page.getByTestId('home-cta').first().boundingBox())!;
	const demo = (await page.getByTestId('home-demo').boundingBox())!;
	expect(demo.y).toBeGreaterThanOrEqual(buttons.y + buttons.height);
	expect(Math.abs(demo.x - title.x)).toBeLessThanOrEqual(1);
	expect(demo.x + demo.width).toBeLessThanOrEqual(390);
});

test('the open-source section is the one dark band: ink, white text, "Always." in a sun mark', async ({
	page
}) => {
	await page.goto('/', { waitUntil: 'networkidle' });
	const band = page.getByTestId('home-open-source');
	await expect(band).toHaveCSS('background-color', INK);
	await expect(band.getByRole('heading', { level: 2 })).toHaveCSS('color', WHITE);
	const accent = band.getByTestId('highlight');
	await expect(accent).toHaveText('Always.');
	await expect(accent).toHaveCSS('background-color', SUN);
	await expect(accent).toHaveCSS('color', INK);
	// The line at the top of the band: the hand in white, the steps in sky.
	const line = band.getByTestId('home-line');
	await expect(line.locator('path').first()).toHaveCSS('stroke', WHITE);
	await expect(line.locator('path').last()).toHaveCSS('stroke', SKY);
	await expect(band.getByRole('paragraph').first()).toHaveCSS('color', WHITE);
	// A sky button with ink text and a white link read on ink; the focus ring turns white.
	const source = band.getByRole('link', { name: 'See the source code' });
	await expect(source).toHaveCSS('background-color', SKY);
	await expect(source).toHaveCSS('color', INK);
	const selfHosted = band.getByRole('link', { name: 'Install it on your own server' });
	await expect(selfHosted).toHaveCSS('color', WHITE);
	for (const link of [source, selfHosted]) {
		await link.focus();
		await expect(link).toHaveCSS('outline-color', WHITE);
	}
	// No other section of the homepage has the ink background.
	const inkSections = await page
		.locator('main section')
		.evaluateAll(
			(sections, ink) => sections.filter((s) => getComputedStyle(s).backgroundColor === ink).length,
			INK
		);
	expect(inkSections).toBe(1);
});

const SELECTION = 'rgb(228, 242, 253)';

/** The short variant of the line, the owner's mock-up: viewBox, then the hand and the steps. */
const SHORT_DEMO = [
	'0 0 190 40',
	'M8 6 C 8 22, 34 30, 44 20 C 52 12, 40 6, 36 16 C 32 28, 60 30, 80 30',
	'M80 30 H104 V18 H128 V30 H152 V18 H182'
];

for (const width of [390, 1440]) {
	test(`the line at ${width} px: decorative, a constant 4 px stroke, three variants in their places`, async ({
		page
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/', { waitUntil: 'networkidle' });
		const screen = await usableWidth(page);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			screen
		);

		// No band of the line after the hero any more.
		await expect(page.getByTestId('home-band')).toHaveCount(0);
		await expect(page.getByText('By hand: what you write')).toHaveCount(0);

		// Every drawing is decorative, the hidden ones too.
		const all = page.locator('main [data-testid="home-line"]');
		for (const line of await all.all()) {
			await expect(line).toHaveAttribute('aria-hidden', 'true');
		}
		// In the demo, the steps (one line across the row on a wide screen, one window beside each
		// number on a phone), the three versions and the dark band.
		const lines = all.filter({ visible: true });
		await expect(lines).toHaveCount(width === 390 ? 8 : 6);
		const strokes = await lines
			.locator('path')
			.evaluateAll((paths) => [
				...new Set(
					paths.map((path) =>
						[
							getComputedStyle(path).strokeWidth,
							path.getAttribute('vector-effect'),
							getComputedStyle(path).strokeLinecap
						].join(' ')
					)
				)
			]);
		expect(strokes).toEqual(['4px non-scaling-stroke round']);

		await test.step('no line under the title, the lead at the column gap, a line in the demo', async () => {
			const hero = page.locator('section[aria-labelledby="home-title"]');
			// The demo's stroke is the hero's only line.
			await expect(hero.getByTestId('home-line')).toHaveCount(1);
			await expect(page.getByTestId('home-demo').getByTestId('home-line')).toHaveCount(1);
			// The lead follows the title at the column's gap, 24 px on a phone and 28 px from 640 px.
			const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
			const lead = (await hero.getByText(/^At the end of a long conversation/).boundingBox())!;
			const gap = lead.y - (title.y + title.height);
			expect(Math.abs(gap - (width === 390 ? 24 : 28))).toBeLessThanOrEqual(1);
			const chat = (await page.getByTestId('home-demo-chat').boundingBox())!;
			const caption = page.getByTestId('home-demo-line');
			await expect(caption).toHaveText('the same note, written by you both');
			const between = (await caption.boundingBox())!;
			const note = (await page.getByTestId('home-demo-note').boundingBox())!;
			expect(between.y).toBeGreaterThanOrEqual(chat.y + chat.height);
			expect(between.y + between.height).toBeLessThanOrEqual(note.y);
		});

		await test.step('the short variant: the mock-up drawing, only in the demo', async () => {
			const drawn = (line: Locator) =>
				line.evaluate((svg) => [
					svg.getAttribute('viewBox'),
					...[...svg.querySelectorAll('path')].map((path) => path.getAttribute('d'))
				]);
			const demo = page.getByTestId('home-demo').getByTestId('home-line');
			expect(await drawn(demo)).toEqual(SHORT_DEMO);
			// At its own size, left of the caption (on a phone the caption wraps under it).
			const box = (await demo.boundingBox())!;
			expect(Math.round(box.width)).toBe(190);
			expect(Math.round(box.height)).toBe(40);
			const caption = (await page.getByTestId('home-demo-line').boundingBox())!;
			if (width === 1440) expect(caption.x).toBeGreaterThanOrEqual(box.x + box.width);
			else expect(caption.y).toBeGreaterThanOrEqual(box.y + box.height - 1);
		});

		await test.step('the long variant: only at the top of the dark band, edge to edge', async () => {
			const band = page.getByTestId('home-open-source').getByTestId('home-line');
			const box = (await band.boundingBox())!;
			expect(box.x).toBeLessThanOrEqual(0.5);
			expect(Math.abs(box.width - screen)).toBeLessThanOrEqual(1);
			// No other line on the page runs from edge to edge.
			const edgeToEdge = await lines.evaluateAll(
				(svgs, edge) =>
					svgs.filter((svg) => {
						const box = svg.getBoundingClientRect();
						return box.left <= 0.5 && box.right >= edge - 1;
					}).length,
				screen
			);
			expect(edgeToEdge).toBe(1);
		});

		await test.step('the three steps on one line', async () => {
			await expect(
				page.getByRole('heading', { level: 2, name: 'Three steps, on one line' })
			).toBeVisible();
			const numbers = page.getByTestId('home-step-number');
			const rings = await numbers.evaluateAll((els) =>
				els.map((el) => {
					const style = getComputedStyle(el);
					const box = el.getBoundingClientRect();
					return [
						style.backgroundColor,
						style.borderTopColor,
						style.borderTopWidth,
						Math.round(box.width)
					];
				})
			);
			expect(rings).toEqual([
				[SUN, NAVY, '2px', 52],
				[WHITE, NAVY, '2px', 52],
				[SKY, NAVY, '2px', 52]
			]);
			const row = page
				.getByTestId('home-steps')
				.locator(':scope > div > [data-testid="home-line"]');
			const windows = page.getByTestId('home-step').getByTestId('home-line');
			await expect(windows).toHaveCount(3);
			await numbers.first().scrollIntoViewIfNeeded();

			if (width === 390) {
				// Stacked on a phone: no line across, a window on it beside each number, level with it.
				await expect(row).toBeHidden();
				const boxes = [];
				for (let i = 0; i < 3; i++) {
					const number = (await numbers.nth(i).boundingBox())!;
					const line = (await windows.nth(i).boundingBox())!;
					boxes.push(number);
					expect(line.x).toBeGreaterThanOrEqual(number.x + number.width);
					expect(line.x + line.width).toBeLessThanOrEqual(screen);
					expect(
						Math.abs(line.y + line.height / 2 - (number.y + number.height / 2))
					).toBeLessThanOrEqual(2);
				}
				expect(boxes[1].y).toBeGreaterThan(boxes[0].y + boxes[0].height);
				expect(Math.abs(boxes[1].x - boxes[0].x)).toBeLessThanOrEqual(1);
				return;
			}

			// One line across the row, behind the three circles, which sit on top of it.
			await expect(row).toBeVisible();
			for (const window of await windows.all()) await expect(window).toBeHidden();
			const placed = await row.evaluate((svg) => {
				const line = svg.getBoundingClientRect();
				const circles = [
					...document.querySelectorAll<HTMLElement>('[data-testid="home-step-number"]')
				].map((circle) => {
					const box = circle.getBoundingClientRect();
					const x = box.left + box.width / 2;
					const y = box.top + box.height / 2;
					const top = document.elementFromPoint(x, y);
					return { x, y, onTop: !!top && circle.contains(top) };
				});
				const list = svg.closest('[data-testid="home-steps"]')!.getBoundingClientRect();
				return { line, circles, list: { left: list.left, width: list.width } };
			});
			// Across the row, its ends within a few pixels of the row's.
			expect(Math.abs(placed.line.left - placed.list.left)).toBeLessThanOrEqual(4);
			expect(Math.abs(placed.line.width - placed.list.width)).toBeLessThanOrEqual(4);
			// Each circle on top of the line, its centre on the line's level and on the reference
			// drawing's centre (half a circle right of 0, 373 and 746 of 1120 units).
			placed.circles.forEach((circle, i) => {
				expect(circle.onTop, `circle ${i + 1} on top`).toBe(true);
				const level = placed.line.top + (placed.line.height * 30) / 60;
				expect(Math.abs(circle.y - level), `circle ${i + 1} level`).toBeLessThanOrEqual(2);
				const reference = placed.line.left + (placed.line.width * (26 + 373 * i)) / 1120;
				expect(Math.abs(circle.x - reference), `circle ${i + 1} across`).toBeLessThanOrEqual(3);
			});
			expect(Math.abs(placed.circles[1].y - placed.circles[0].y)).toBeLessThanOrEqual(1);
		});

		await test.step('who wrote each version, in a 44 px square', async () => {
			const writers = page.getByTestId('home-writer');
			expect(
				await writers.evaluateAll((els) =>
					els.map((el) => {
						const box = el.getBoundingClientRect();
						return [
							el.dataset.writer,
							getComputedStyle(el).backgroundColor,
							Math.round(box.width),
							Math.round(box.height),
							el.getAttribute('aria-hidden')
						];
					})
				)
			).toEqual([
				['person', SUN, 44, 44, 'true'],
				['assistant', SKY, 44, 44, 'true'],
				['assistant', SKY, 44, 44, 'true']
			]);
			const inks = await writers
				.locator('path')
				.evaluateAll((paths) => [...new Set(paths.map((path) => getComputedStyle(path).stroke))]);
			expect(inks).toEqual([INK]);
		});

		await test.step('the symbol on the last band, in ink, to the right of the text', async () => {
			const symbol = page.getByTestId('home-final-mark');
			await expect(symbol).toHaveAttribute('aria-hidden', 'true');
			if (width === 390) {
				await expect(symbol).toBeHidden();
				return;
			}
			await expect(symbol).toBeVisible();
			const title = (await page.getByRole('heading', { level: 2, name: /^Try it/ }).boundingBox())!;
			const box = (await symbol.boundingBox())!;
			expect(box.x).toBeGreaterThanOrEqual(title.x + title.width);
			const colours = await symbol
				.locator('path')
				.evaluateAll((paths) => [...new Set(paths.map((path) => getComputedStyle(path).stroke))]);
			expect(colours).toEqual([INK]);
		});

		await test.step('the name, huge under the footer, decorative and cut at the bottom', async () => {
			const word = page.getByTestId('site-footer-word');
			await expect(word).toHaveAttribute('aria-hidden', 'true');
			await expect(word).toBeVisible();
			const name = (await page.getByTestId('site-header').getByTestId('logo').innerText()).trim();
			const drawn = await word.evaluate((el) => {
				const glyphs = el.firstElementChild as HTMLElement;
				const style = getComputedStyle(glyphs);
				const box = el.getBoundingClientRect();
				return {
					content: getComputedStyle(glyphs, '::before').content,
					text: el.textContent,
					colour: style.color,
					family: style.fontFamily,
					cut: glyphs.getBoundingClientRect().bottom > box.bottom + 1,
					fromBottom: document.documentElement.scrollHeight - (box.bottom + window.scrollY),
					inside:
						box.left >= 0 &&
						box.right <= document.documentElement.getBoundingClientRect().width + 0.5
				};
			});
			// Generated content: the name is drawn, but it is no text of the page.
			expect(drawn.content).toBe(`"${name}"`);
			expect(drawn.text).toBe('');
			expect(drawn.colour).toBe(SELECTION);
			expect(drawn.family).toMatch(/Fraunces/);
			expect(drawn.cut).toBe(true);
			expect(Math.abs(drawn.fromBottom)).toBeLessThanOrEqual(1);
			expect(drawn.inside).toBe(true);
		});
	});

	test(`the examples at ${width} px: four, ${width === 390 ? 'one' : 'two'} per row`, async ({
		page
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/', { waitUntil: 'networkidle' });
		const examples = page.getByTestId('home-example');
		await expect(examples).toHaveCount(4);
		await expect(examples.getByRole('heading', { level: 3 })).toHaveText([
			'Meetings and decisions',
			'Code documentation',
			'A home renovation',
			'A business'
		]);
		const perRow = () =>
			examples.evaluateAll((cards) => {
				const tops = cards.map((card) => Math.round(card.getBoundingClientRect().top));
				return [...new Set(tops)].map((top) => tops.filter((t) => Math.abs(t - top) <= 1).length);
			});
		await expect.poll(perRow).toEqual(width === 390 ? [1, 1, 1, 1] : [2, 2]);
		const boxes = await examples.evaluateAll((cards) =>
			cards.map((card) => {
				const box = card.getBoundingClientRect();
				return { left: box.left, right: box.right };
			})
		);
		// The rows line up: the same columns in each.
		expect(Math.abs(boxes[2].left - boxes[0].left)).toBeLessThanOrEqual(1);
		if (width !== 390) {
			expect(Math.abs(boxes[3].left - boxes[1].left)).toBeLessThanOrEqual(1);
			expect(boxes[1].left).toBeGreaterThan(boxes[0].right);
		}
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			await usableWidth(page)
		);
	});

	test(`the note history at ${width} px: three versions in shared columns, only the latest highlighted`, async ({
		page
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/', { waitUntil: 'networkidle' });
		const rows = page.getByTestId('home-version');
		await expect(rows).toHaveCount(3);
		await expect(rows.getByTestId('home-version-number')).toHaveText([
			'Version 3',
			'Version 2',
			'Version 1'
		]);
		await expect(rows.getByTestId('home-version-who')).toHaveText([
			'You, on the site',
			'Claude work',
			'Claude work'
		]);
		const measure = () =>
			rows.evaluateAll((lis) =>
				lis.map((li) => {
					const box = (id: string) =>
						li.querySelector<HTMLElement>(`[data-testid="${id}"]`)!.getBoundingClientRect();
					const style = getComputedStyle(li);
					return {
						icon: box('home-writer').left,
						number: box('home-version-number').left,
						badge: box('home-version-who'),
						what: box('home-version-what'),
						spacing: [
							style.paddingTop,
							style.paddingRight,
							style.paddingBottom,
							style.paddingLeft,
							style.borderTopWidth,
							style.borderLeftWidth
						].join(' '),
						background: style.backgroundColor
					};
				})
			);
		// Laid out once the fonts settle.
		await expect
			.poll(async () => {
				const [first, ...others] = await measure();
				return others.every(
					(row) =>
						Math.abs(row.icon - first.icon) <= 1 &&
						Math.abs(row.number - first.number) <= 1 &&
						Math.abs(row.badge.left - first.badge.left) <= 1
				);
			})
			.toBe(true);
		const measured = await measure();
		const [first] = measured;
		for (const [i, row] of measured.entries()) {
			const name = `version ${3 - i}`;
			// Icon, version and badge start where they start in the first row.
			expect(Math.abs(row.icon - first.icon), name).toBeLessThanOrEqual(1);
			expect(Math.abs(row.number - first.number), name).toBeLessThanOrEqual(1);
			expect(Math.abs(row.badge.left - first.badge.left), name).toBeLessThanOrEqual(1);
			// Columns in order: icon, version, badge.
			expect(row.number, name).toBeGreaterThan(row.icon);
			expect(row.badge.left, name).toBeGreaterThan(row.number);
			// The text under the badge, starting where it starts, in every row.
			expect(row.what.top, name).toBeGreaterThanOrEqual(row.badge.bottom - 0.5);
			expect(Math.abs(row.what.left - row.badge.left), name).toBeLessThanOrEqual(1);
			// The same padding and border in every row; only the latest has a background.
			expect(row.spacing, name).toBe(first.spacing);
			expect(row.background, name).toBe(i === 0 ? SELECTION : 'rgba(0, 0, 0, 0)');
		}
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			await usableWidth(page)
		);
	});

	test(`the highlighter marks at ${width} px: one line each, ink on sun or sky, slightly tilted`, async ({
		page,
		context,
		baseURL
	}) => {
		await page.setViewportSize({ width, height: 900 });
		for (const locale of ['pt-pt', 'en']) {
			await context.addCookies([{ name: 'PARAGLIDE_LOCALE', value: locale, url: baseURL! }]);
			await page.goto('/', { waitUntil: 'networkidle' });
			const marks = page.getByTestId('highlight');
			// The hero's two, the assistants, the point and its history, the examples, the steps,
			// control, "Always." and the last band.
			await expect(marks).toHaveCount(10);
			const found = await marks.evaluateAll((els) =>
				els.map((el) => {
					// One line of text: every fragment of the words on the same line.
					const range = document.createRange();
					range.selectNodeContents(el);
					const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
					const style = getComputedStyle(el);
					return {
						text: el.textContent,
						mark: el.dataset.mark,
						lines: tops.size,
						background: style.backgroundColor,
						colour: style.color,
						radius: style.borderTopLeftRadius,
						rotate: style.rotate
					};
				})
			);
			expect(found.filter((f) => f.mark === 'sun').length).toBeGreaterThan(0);
			expect(found.filter((f) => f.mark === 'sky').length).toBeGreaterThan(0);
			for (const mark of found) {
				const label = `${locale}: "${mark.text}"`;
				expect(mark.lines, label).toBe(1);
				expect(mark.background, label).toBe(mark.mark === 'sun' ? SUN : SKY);
				expect(mark.colour, label).toBe(INK);
				expect(mark.radius, label).toBe('6px');
				const degrees = parseFloat(mark.rotate);
				expect(degrees, label).toBeGreaterThanOrEqual(-2);
				expect(degrees, label).toBeLessThanOrEqual(1);
				expect(degrees, label).not.toBe(0);
			}
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
				locale
			).toBeLessThanOrEqual(width);
		}
	});
}

test('the name under the footer is only on the homepage', async ({ page }) => {
	await page.goto('/', { waitUntil: 'networkidle' });
	await expect(page.getByTestId('site-footer-word')).toHaveCount(1);
	for (const path of ['/precos', '/equipas', '/privacidade']) {
		await page.goto(path, { waitUntil: 'networkidle' });
		await expect(page.getByTestId('site-footer-word'), path).toHaveCount(0);
	}
});

test('the colour roles: sky primary buttons, the navy Team card with a sun button, sun chips', async ({
	page
}) => {
	await page.goto('/', { waitUntil: 'networkidle' });
	const hero = page.getByTestId('home-cta').first().getByRole('link', { name: 'Open my notebook' });
	await expect(hero).toHaveCSS('background-color', SKY);
	await expect(hero).toHaveCSS('color', INK);
	// On the sky band a sky button would not show: navy with white text.
	const final = page.getByTestId('home-final').getByRole('link', { name: 'Open my notebook' });
	await expect(final).toHaveCSS('background-color', NAVY);
	await expect(final).toHaveCSS('color', WHITE);
	await expect(
		page.getByTestId('home-demo').locator('span', { hasText: 'Saved by' }).first()
	).toHaveCSS('background-color', SUN);
	const highlighted = page
		.getByTestId('home-plan')
		.filter({ has: page.getByRole('heading', { name: 'Team', exact: true }) });
	await expect(highlighted).toHaveCSS('background-color', NAVY);

	await page.goto('/precos', { waitUntil: 'networkidle' });
	const team = page.getByTestId('pricing-team');
	await expect(team).toHaveCSS('background-color', NAVY);
	await expect(team).toHaveCSS('color', WHITE);
	await expect(team.locator('li svg').first()).toHaveCSS('color', SUN);
	const trial = page.getByTestId('pricing-team-trial');
	await expect(trial).toHaveCSS('background-color', SUN);
	await expect(trial).toHaveCSS('color', INK);
	// Inside the navy card the focus ring is white.
	await trial.focus();
	await expect(trial).toHaveCSS('outline-color', WHITE);
	await expect(page.getByTestId('pricing-plan').first().locator('li svg').first()).toHaveCSS(
		'color',
		NAVY
	);
});

for (const width of [390, 1440]) {
	test(`the pricing and teams pages pass axe at ${width} px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		for (const path of ['/precos', '/equipas']) {
			await page.goto(path, { waitUntil: 'networkidle' });
			const found = await axeFindings(page, `${path} at ${width} px`);
			expect(found, describeFindings(found)).toEqual([]);
		}
	});
}

test('the teams page describes the team plan and offers its trial', async ({ page }) => {
	await page.goto('/equipas', { waitUntil: 'networkidle' });
	await expect(page.locator('main')).not.toContainText(/on its way/);
	for (const title of [
		'A team space of notes',
		'Skills for the whole team',
		'Administration and a log',
		'Your own notebook stays yours'
	]) {
		await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
	}
	// The trial of config/plans.e2e.json: 21 days, 4 seats.
	await expect(page.getByTestId('teams-trial-terms')).toHaveText(
		'The first 21 days are free, for up to 4 people.'
	);
	await expect(page.getByRole('link', { name: 'Try it free' })).toHaveAttribute(
		'href',
		'/login?next=%2Fsettings%2Fteam'
	);
	await expect(page.getByRole('link', { name: 'See plans and prices' })).toHaveAttribute(
		'href',
		'/precos'
	);
});

test('each landing page answers with its heading and the footer', async ({ page }) => {
	for (const [path, h1] of landings) {
		const response = await page.goto(path);
		expect(response?.status(), path).toBe(200);
		await expect(page.getByRole('heading', { level: 1 }), path).toHaveText(h1);
		await expect(page.getByTestId('site-footer-tagline')).toHaveText(
			'An open-source project by Boathouse Group'
		);
	}
	for (const path of ['/empresas', '/self-hosted', '/precos']) {
		await page.goto(path);
		await expect(page.getByTestId('company-band'), path).toContainText('Boathouse Mast');
	}
});

test('the pricing page has four plans; the team trial goes through sign-in to the team tab', async ({
	page
}) => {
	await page.goto('/precos', { waitUntil: 'networkidle' });
	await expect(page.getByTestId('pricing-plan')).toHaveCount(2);
	const team = page.getByTestId('pricing-team');
	await expect(team.getByRole('heading', { level: 3 })).toHaveText('Team');
	// The team plan of config/plans.e2e.json: at least 3 seats, a trial of 21 days and 4 seats.
	await expect(team).toContainText('For teams of 3 people or more.');
	await expect(page.getByTestId('pricing-team-trial-terms')).toHaveText(
		'The first 21 days are free, for up to 4 people.'
	);
	const enterprise = page.getByTestId('pricing-enterprise');
	await expect(enterprise.getByRole('heading', { level: 3 })).toHaveText('Enterprise');
	await expect(enterprise.getByRole('link', { name: 'Talk to us' })).toHaveAttribute(
		'href',
		'/empresas#contact'
	);
	await expect(page.getByText(/Prefer your own server\?/)).toBeVisible();

	await page.getByTestId('pricing-team-trial').click();
	await expect(page).toHaveURL(/\/login\?next=%2Fsettings%2Fteam$/);
	const email = `pricing-team-${Date.now()}@example.test`;
	await page.locator('input[name="email"]').fill(email);
	const before = await existingEmailIds(email);
	await page.locator('form:has(input[name="email"]) button[type="submit"]').click();
	const mail = await waitForEmail(email, 30_000, before);
	await page.goto(firstLink(mail.text, '/magic-link/verify'));
	// Someone without a team lands on the team offer of the plan page.
	await expect(page).toHaveURL(/\/settings\/plan\?team$/);
	await expect(page.getByTestId('team-trial-submit')).toBeVisible();

	// Signed in, the button goes straight there, and the sign-in page sends there too.
	await page.goto('/precos', { waitUntil: 'networkidle' });
	await expect(page.getByTestId('pricing-team-trial')).toHaveAttribute('href', '/settings/team');
	await page.goto('/login?next=%2Fsettings%2Fteam');
	await expect(page).toHaveURL(/\/settings\/plan\?team$/);
	await page.goto('/login?next=%2F%2Fevil.test');
	await expect(page).toHaveURL(/\/notes/);
});

test('the Passagem logo: header and footer, favicon, app icons and the email image', async ({
	page,
	request
}) => {
	await page.goto('/');
	// The header lockup: the mark drawn inline, then the name from configuration.
	const header = page.getByTestId('site-header').getByTestId('logo');
	await expect(header.locator('svg path')).toHaveCount(2);
	await expect(header.locator('svg path').first()).toHaveClass(/stroke-navy/);
	await expect(header.locator('svg path').last()).toHaveClass(/stroke-sky/);
	await expect(page.locator('footer').getByTestId('logo')).toBeVisible();

	for (const rel of ['icon', 'apple-touch-icon', 'manifest']) {
		await expect(page.locator(`head link[rel="${rel}"]`).first()).toHaveCount(1);
	}
	// The favicon and the app icon are the crop of the loop: the same drawing, zoomed.
	// The head links the icons by real same-origin URLs (never a data: URL, which favicon
	// crawlers cannot use), the SVG first, then PNGs whose size is a multiple of 48 px.
	const expectedIcons = [
		['/favicon.svg', 'image/svg+xml', 'any'],
		['/favicon-48.png', 'image/png', '48x48'],
		['/icon-192.png', 'image/png', '192x192'],
		['/favicon.ico', 'image/x-icon', '16x16 32x32 48x48']
	];
	// Crawlers read the server's HTML, so its links are checked exactly.
	const html = await (await request.get('/')).text();
	const served = [...html.matchAll(/<link rel="icon"([^>]*)>/g)].map(([, attrs]) =>
		['href', 'type', 'sizes'].map((name) => new RegExp(`${name}="([^"]*)"`).exec(attrs)?.[1])
	);
	expect(served).toEqual(expectedIcons);
	// After hydration the production build may write the same URLs in absolute form.
	const icons = await page
		.locator('head link[rel="icon"]')
		.evaluateAll((links) =>
			links.map((link) => [
				new URL(link.getAttribute('href') ?? '', location.href).pathname,
				link.getAttribute('type'),
				link.getAttribute('sizes')
			])
		);
	expect(icons).toEqual(expectedIcons);
	expect(
		await page.evaluate(() => {
			const links = [...document.head.children];
			const first = links.findIndex((el) => el.matches('link[rel="icon"]'));
			const title = links.findIndex((el) => el.matches('title'));
			return first >= 0 && first < title;
		})
	).toBe(true);
	for (const href of ['/favicon.svg', '/icon.svg']) {
		const response = await request.get(href);
		expect(response.status(), href).toBe(200);
		expect(response.headers()['content-type'], href).toContain('image/svg+xml');
		const svg = await response.text();
		expect(svg, href).toMatch(/viewBox=["']6 22 62 62["']/);
		expect(svg, href).toMatch(/d=["']M12 64 C 12 40, 40 32, 38 52/);
	}
	for (const path of [
		'/favicon-48.png',
		'/apple-touch-icon.png',
		'/icon-192.png',
		'/icon-512.png',
		'/email-logo.png'
	]) {
		const response = await request.get(path);
		expect(response.status(), path).toBe(200);
		expect(response.headers()['content-type'], path).toContain('image/png');
	}
	// The one the browsers and crawlers ask for without a link.
	const ico = await request.get('/favicon.ico');
	expect(ico.status()).toBe(200);
	expect(ico.headers()['content-type']).toMatch(/^image\/(x-icon|vnd\.microsoft\.icon)/);
	expect(ico.headers()['cache-control']).toContain('max-age=');
	expect((await ico.body()).readUInt16LE(4)).toBe(3);
	const manifest = await request.get('/manifest.webmanifest');
	expect(manifest.status()).toBe(200);
	const body = (await manifest.json()) as { name: string; icons: { src: string }[] };
	expect(body.name).toBeTruthy();
	expect(body.icons.map((i) => i.src)).toEqual(['/icon.svg', '/icon-192.png', '/icon-512.png']);
});

test('an unknown template is not found', async ({ page }) => {
	const response = await page.goto('/modelos/unknown');
	expect(response?.status()).toBe(404);
});

test('the companies form sends the message to the team', async ({ page }) => {
	const company = `E2E Company ${Date.now()}`;
	const before = await existingEmailIds(CONTACT_EMAIL);
	await page.goto('/empresas', { waitUntil: 'networkidle' });
	const form = page.locator('#contact form');
	await form.locator('input[name="name"]').fill('E2E Visitor');
	await form.locator('input[name="email"]').fill('visitor@example.test');
	await form.locator('input[name="company"]').fill(company);
	await form.locator('textarea[name="message"]').fill('We would like to try it with our team.');
	await form.locator('button[type="submit"]').click();
	await expect(page.getByTestId('contact-sent')).toContainText('visitor@example.test');

	const mail = await waitForEmail(CONTACT_EMAIL, 30_000, before, (s) => s.includes(company));
	expect(mail.text).toContain('We would like to try it with our team.');
	expect(mail.text).toContain('visitor@example.test');
});

/** The language switch in the footer: a navigation named by its visible label. */
const languageSwitch = (page: Page) =>
	page.getByRole('contentinfo').getByRole('navigation', { name: /^(Language|Língua)$/ });
/** Its button, the disclosure's summary, which shows the current language. */
const languageButton = (page: Page) => languageSwitch(page).getByTestId('locale-switch-button');
/** The open list of languages, one link each. */
const languageList = (page: Page) => languageSwitch(page).getByTestId('locale-switch-list');
const languageIsOpen = (page: Page) => languageSwitch(page).locator('details');

/** The language cookie of a browser context, if any. */
async function storedLanguage(context: BrowserContext): Promise<string | undefined> {
	return (await context.cookies()).find((cookie) => cookie.name === 'PARAGLIDE_LOCALE')?.value;
}

test('the language switch is in the footer, a button that opens a list of languages', async ({
	page
}) => {
	// The full footer (the homepage, pricing) and the short one (sign-in).
	for (const path of ['/', '/precos', '/login']) {
		await page.goto(path, { waitUntil: 'networkidle' });
		await expect(languageSwitch(page), path).toBeVisible();
		await expect(languageSwitch(page).getByText('Language', { exact: true })).toBeVisible();
		// The button shows the language and is named by the label and its own text (WCAG 2.5.3).
		const button = languageButton(page);
		await expect(button, path).toHaveText('English');
		await expect(button, path).toHaveAccessibleName('Language English');
		await expect(languageIsOpen(page)).toHaveJSProperty('open', false);
		await expect(languageList(page)).toBeHidden();
		// The footer's only control that is no link, and none in the header.
		await expect(page.getByRole('contentinfo').locator('button, summary, select')).toHaveCount(1);
		await expect(
			page.getByTestId('site-header').getByRole('navigation', { name: 'Language' }),
			path
		).toHaveCount(0);
		await expect(page.getByTestId('site-header').locator('summary'), path).toHaveCount(0);

		await button.click();
		await expect(languageIsOpen(page)).toHaveJSProperty('open', true);
		const links = languageList(page).getByRole('link');
		// Each language in its own, without its region while it has one variant.
		await expect(links).toHaveText(['English', 'Português']);
		const marks = await links.evaluateAll((all: HTMLAnchorElement[]) =>
			all.map((link) => [link.lang, link.hreflang, link.getAttribute('aria-current')])
		);
		expect(marks).toEqual([
			['en', 'en', 'true'],
			['pt-PT', 'pt-PT', null]
		]);
		// The current one is marked by a check mark too, not by its colour alone.
		await expect(links.first().locator('svg')).toHaveCount(1);
		await expect(links.nth(1).locator('svg')).toHaveCount(0);
		for (const link of await links.all()) {
			expect((await link.boundingBox())!.height, path).toBeGreaterThanOrEqual(40);
		}
	}
	await expect(page.getByTestId('site-footer-short')).toBeVisible();
});

test('the language switch chooses with the mouse and keeps the page', async ({ page, context }) => {
	await page.goto('/precos?from=test', { waitUntil: 'networkidle' });
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	// One click opens, another chooses.
	await languageButton(page).click();
	await languageList(page).getByRole('link', { name: 'Português' }).click();
	await expect(page.locator('html')).toHaveAttribute('lang', 'pt-PT');
	await expect(page).toHaveURL(/\/precos\?from=test$/);
	expect(await storedLanguage(context)).toBe('pt-pt');
	await expect(languageSwitch(page)).toHaveAccessibleName('Língua');
	await expect(languageButton(page)).toHaveText('Português');
	await expect(languageButton(page)).toHaveAccessibleName('Língua Português');
	// The whole page renders in the new language, not only the switch.
	await expect(page.getByTestId('site-footer-tagline')).toHaveText(
		'Um projeto open source da Boathouse Group'
	);
	await expect(page.getByRole('link', { name: 'Preços' }).first()).toBeVisible();
	await page.waitForLoadState('networkidle');

	await languageButton(page).click();
	const links = languageList(page).getByRole('link');
	await expect(links).toHaveText(['English', 'Português']);
	await expect(links.nth(1)).toHaveAttribute('aria-current', 'true');
	await links.first().click();
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	await expect(page).toHaveURL(/\/precos\?from=test$/);
	expect(await storedLanguage(context)).toBe('en');
});

test('the language switch works with the keyboard only', async ({ page }) => {
	await page.goto('/login', { waitUntil: 'networkidle' });
	const footer = page.getByRole('contentinfo');
	// Tab from the footer's last link (the source's) reaches the button, after the legal links.
	await footer.getByRole('link', { name: 'Terms' }).focus();
	await page.keyboard.press('Tab');
	await expect(footer.getByTestId('site-footer-source')).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(languageButton(page)).toBeFocused();
	// Space and Enter open and close it.
	await page.keyboard.press('Space');
	await expect(languageIsOpen(page)).toHaveJSProperty('open', true);
	await page.keyboard.press('Space');
	await expect(languageIsOpen(page)).toHaveJSProperty('open', false);
	await page.keyboard.press('Enter');
	await expect(languageIsOpen(page)).toHaveJSProperty('open', true);
	// Tab goes through the languages, and Enter chooses.
	await page.keyboard.press('Tab');
	await expect(languageList(page).getByRole('link', { name: 'English' })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(languageList(page).getByRole('link', { name: 'Português' })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page.locator('html')).toHaveAttribute('lang', 'pt-PT');
	await expect(page).toHaveURL(/\/login$/);
});

test('the language switch closes with Escape and with a click outside', async ({ page }) => {
	await page.goto('/precos', { waitUntil: 'networkidle' });
	await test.step('Escape closes it and gives the focus back to the button', async () => {
		await languageButton(page).click();
		await expect(languageList(page)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(languageIsOpen(page)).toHaveJSProperty('open', false);
		await expect(languageButton(page)).toBeFocused();
		// Also from a language in the list.
		await page.keyboard.press('Enter');
		await page.keyboard.press('Tab');
		await expect(languageList(page).getByRole('link', { name: 'English' })).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(languageList(page)).toBeHidden();
		await expect(languageButton(page)).toBeFocused();
	});

	await test.step('a click outside closes it and changes nothing', async () => {
		await languageButton(page).click();
		await expect(languageList(page)).toBeVisible();
		await page.getByRole('heading', { level: 1 }).click();
		await expect(languageIsOpen(page)).toHaveJSProperty('open', false);
		await expect(page.locator('html')).toHaveAttribute('lang', 'en');
		await expect(page).toHaveURL(/\/precos$/);
	});
});

test('the language switch opens and chooses without JavaScript', async ({ browser, baseURL }) => {
	const context = await browser.newContext({
		baseURL,
		locale: 'en-GB',
		javaScriptEnabled: false,
		ignoreHTTPSErrors: true
	});
	const plain = await context.newPage();
	await plain.goto('/precos?from=test');
	await expect(languageList(plain)).toBeHidden();
	await languageButton(plain).click();
	await expect(languageIsOpen(plain)).toHaveJSProperty('open', true);
	await expect(languageList(plain).getByRole('link')).toHaveText(['English', 'Português']);
	await languageList(plain).getByRole('link', { name: 'Português' }).click();
	await expect(plain.locator('html')).toHaveAttribute('lang', 'pt-PT');
	await expect(plain).toHaveURL(/\/precos\?from=test$/);
	await expect(languageButton(plain)).toHaveText('Português');
	expect(await storedLanguage(context)).toBe('pt-pt');
	await context.close();
});

test('on a phone the language switch keeps one line and its list stays on the screen', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	for (const path of ['/', '/login']) {
		await page.goto(path, { waitUntil: 'networkidle' });
		const label = languageSwitch(page).getByText('Language', { exact: true });
		const button = languageButton(page);
		await button.scrollIntoViewIfNeeded();
		const labelBox = (await label.boundingBox())!;
		const buttonBox = (await button.boundingBox())!;
		// The label beside the button, on one line, and the button a 44 px target.
		expect(labelBox.x + labelBox.width, path).toBeLessThanOrEqual(buttonBox.x);
		const middle = (box: { y: number; height: number }) => box.y + box.height / 2;
		expect(Math.abs(middle(labelBox) - middle(buttonBox)), path).toBeLessThan(4);
		expect(buttonBox.height, path).toBeGreaterThanOrEqual(44);
		expect(buttonBox.x + buttonBox.width, path).toBeLessThanOrEqual(390);

		await button.click();
		const list = languageList(page);
		await expect(list).toBeVisible();
		const listBox = (await list.boundingBox())!;
		// It opens upwards, above the button, inside the screen.
		expect(listBox.y + listBox.height, path).toBeLessThanOrEqual(buttonBox.y);
		expect(listBox.x, path).toBeGreaterThanOrEqual(0);
		expect(listBox.x + listBox.width, path).toBeLessThanOrEqual(390);
		expect(listBox.y, path).toBeGreaterThanOrEqual(0);
		for (const link of await list.getByRole('link').all()) {
			expect((await link.boundingBox())!.height, path).toBeGreaterThanOrEqual(44);
		}
		expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThan(391);
	}
});

test('the language is stored only when the person chooses it', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, locale: 'pt-PT', ignoreHTTPSErrors: true });
	const page = await context.newPage();
	await page.goto('/', { waitUntil: 'networkidle' });
	await expect(page.locator('html')).toHaveAttribute('lang', 'pt-PT');
	// A first visit, and a page change in the browser, store nothing.
	await page.getByRole('contentinfo').getByRole('link', { name: 'Preços' }).click();
	await expect(page).toHaveURL(/\/precos$/);
	await page.waitForLoadState('networkidle');
	expect(await storedLanguage(context)).toBeUndefined();
	expect(await page.evaluate(() => document.cookie)).not.toContain('PARAGLIDE_LOCALE');

	// Choosing stores it, and it then wins over the browser's language.
	await languageButton(page).click();
	await languageList(page).getByRole('link', { name: 'English' }).click();
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	expect(await storedLanguage(context)).toBe('en');
	await page.goto('/', { waitUntil: 'networkidle' });
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	await expect(languageButton(page)).toHaveText('English');
	await context.close();
});

test('the language switch in the notebook, signed in', async ({ page }) => {
	await signUp(page, `e2e-language-${Date.now()}@example.test`);
	await expect(page.getByTestId('site-footer-short')).toBeVisible();
	await page.waitForLoadState('networkidle');
	await languageButton(page).click();
	await languageList(page).getByRole('link', { name: 'Português' }).click();
	await expect(page.locator('html')).toHaveAttribute('lang', 'pt-PT');
	await expect(page).toHaveURL(/\/notes/);
	await expect(page.getByRole('link', { name: 'Notas', exact: true })).toBeVisible();
});

test('/locale takes only a known language, a path of this site and a choice made here', async ({
	page
}) => {
	const choose = (params: Record<string, string>, headers: Record<string, string> = {}) =>
		page.request.get(`/locale?${new URLSearchParams(params)}`, { headers, maxRedirects: 0 });
	const unknown = await choose({ locale: 'xx', back: 'https://elsewhere.test/x' });
	expect(unknown.status()).toBe(303);
	expect(unknown.headers()['location']).toBe('/notes');
	expect(unknown.headers()['set-cookie'] ?? '').not.toContain('PARAGLIDE_LOCALE');
	const known = await choose({ locale: 'pt-pt', back: '//elsewhere.test/x' });
	expect(known.headers()['location']).toBe('/notes');
	expect(known.headers()['set-cookie']).toContain('PARAGLIDE_LOCALE=pt-pt');
	const kept = await choose({ locale: 'en', back: '/precos?from=test' });
	expect(kept.headers()['location']).toBe('/precos?from=test');
	// A link on another site goes back without choosing.
	const elsewhere = await choose(
		{ locale: 'pt-pt', back: '/' },
		{ 'sec-fetch-site': 'cross-site' }
	);
	expect(elsewhere.status()).toBe(303);
	expect(elsewhere.headers()['set-cookie'] ?? '').not.toContain('PARAGLIDE_LOCALE');
	// The form post of the former switch is gone.
	expect((await page.request.post('/locale', { maxRedirects: 0 })).status()).not.toBe(303);
});

/** The browser's language, then the page's `lang`, the switch's text and the footer's text. */
const BROWSER_LANGUAGES: [browser: string, lang: string, name: string, tagline: string][] = [
	['pt-PT', 'pt-PT', 'Português', 'Um projeto open source da Boathouse Group'],
	['pt-BR', 'pt-PT', 'Português', 'Um projeto open source da Boathouse Group'],
	['pt', 'pt-PT', 'Português', 'Um projeto open source da Boathouse Group'],
	['en-US', 'en', 'English', 'An open-source project by Boathouse Group'],
	['de-DE', 'en', 'English', 'An open-source project by Boathouse Group']
];

for (const [language, lang, name, tagline] of BROWSER_LANGUAGES) {
	test(`with no choice made, a ${language} browser opens the site in ${lang}`, async ({
		browser,
		baseURL
	}) => {
		const context = await browser.newContext({
			baseURL,
			locale: language,
			ignoreHTTPSErrors: true
		});
		const page = await context.newPage();
		await page.goto('/', { waitUntil: 'networkidle' });
		await expect(page.locator('html')).toHaveAttribute('lang', lang);
		// Once the scripts run the page stays in that language, and nothing is stored.
		await expect(page.getByTestId('site-footer-tagline')).toHaveText(tagline);
		await expect(languageButton(page)).toHaveText(name);
		expect(await storedLanguage(context)).toBeUndefined();
		await context.close();
	});
}

test('the connector documentation names the support address from the configuration', async ({
	page
}) => {
	await page.goto('/ajuda/conector', { waitUntil: 'networkidle' });
	await expect(page.getByRole('heading', { level: 2, name: 'Support' })).toBeVisible();
	await expect(page.getByRole('main')).toContainText(`Write to ${SUPPORT_EMAIL}.`);
	await expect(page.getByRole('main')).not.toContainText('caderno.io');
	await expect(page.getByRole('main')).not.toContainText('{{');
});

test('on the hosted service the privacy policy and the terms exist and every footer links them', async ({
	page
}) => {
	for (const [path, title] of [
		['/privacidade', /Privacy policy/],
		['/termos', /Terms of use/]
	] as const) {
		const response = await page.goto(path, { waitUntil: 'networkidle' });
		expect(response?.status(), path).toBe(200);
		await expect(page.getByRole('heading', { level: 1 }), path).toHaveText(title);
	}
	// The full footer (the homepage) and the short one (sign-in).
	for (const path of ['/', '/login']) {
		await page.goto(path, { waitUntil: 'networkidle' });
		const legal = page.getByRole('contentinfo').getByRole('link', { name: /^(Privacy|Terms)$/ });
		await expect(legal, path).toHaveCount(2);
		await expect(legal.first(), path).toHaveAttribute('href', '/privacidade');
		await expect(legal.last(), path).toHaveAttribute('href', '/termos');
	}
	await page.goto('/ajuda/conector', { waitUntil: 'networkidle' });
	await expect(page.getByRole('main')).toContainText('See also the privacy policy and the terms.');
});

test('the choice in the switch wins over the browser language', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, locale: 'pt-BR', ignoreHTTPSErrors: true });
	await context.addCookies([{ name: 'PARAGLIDE_LOCALE', value: 'en', url: baseURL! }]);
	const page = await context.newPage();
	await page.goto('/', { waitUntil: 'networkidle' });
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	await expect(languageButton(page)).toHaveText('English');
	await context.close();
});
