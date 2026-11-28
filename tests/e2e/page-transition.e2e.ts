import { expect, test, type Page } from './helpers/test';
import { signUp } from './helpers/flows';

/**
 * The page transition (wiki/features/design-system.md, "Page transitions"): what is named when a
 * view transition starts, that the new page ends visible and the focus and the skip link still
 * work, and that with reduced motion or without the View Transitions API the page swaps at once.
 * The project runs with `reducedMotion: 'reduce'`; the animated cases ask for motion here.
 */

/** The view-transition names on screen at the moment a transition starts. */
interface Started {
	kind: string | null;
	main: string;
	inner: string;
	marker: string | null;
	/** The header's logo line, which never moves. */
	line: string;
}

type Recorder = Window & { pageTransitions?: Started[] };

/** Wraps `document.startViewTransition` in every document of the page, to record each call. */
async function recordTransitions(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const recorder = window as Recorder;
		recorder.pageTransitions = [];
		const start = Object.getOwnPropertyDescriptor(Document.prototype, 'startViewTransition')
			?.value as Document['startViewTransition'] | undefined;
		if (typeof start !== 'function') return;
		Document.prototype.startViewTransition = function (
			this: Document,
			...args: Parameters<Document['startViewTransition']>
		) {
			const name = (el: Element | null) =>
				el ? getComputedStyle(el).getPropertyValue('view-transition-name') : 'absent';
			const marker = this.querySelector('[data-testid="site-header"] .nav-marker');
			recorder.pageTransitions?.push({
				kind: this.documentElement.getAttribute('data-page-transition'),
				main: name(this.getElementById('main')),
				inner: name(this.querySelector('[data-page-transition-inner]')),
				marker: marker ? name(marker) : null,
				line: name(this.querySelector('[data-testid="logo-line"]'))
			});
			return start.apply(this, args);
		};
	});
}

function started(page: Page): Promise<Started[]> {
	return page.evaluate(() => (window as Recorder).pageTransitions ?? []);
}

/** No transition is running: the mark on `<html>` is gone and the content is fully shown. */
async function expectSettled(page: Page): Promise<void> {
	await expect
		.poll(() => page.evaluate(() => document.documentElement.hasAttribute('data-page-transition')))
		.toBe(false);
	await expect(page.locator('h1').first()).toBeVisible();
	expect(await page.locator('#main').evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
}

/** After a navigation the next Tab is the skip link, and it takes the focus to the content. */
async function expectSkipLink(page: Page): Promise<void> {
	await page.keyboard.press('Tab');
	await expect(page.getByTestId('skip-link')).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page.locator('#main')).toBeFocused();
}

function mainNav(page: Page) {
	return page.getByTestId('site-header').getByRole('navigation', { name: 'Main' });
}

function settingsTab(page: Page, name: string) {
	return page.getByTestId('settings-page').getByRole('navigation').getByRole('link', { name });
}

test.describe('with motion', () => {
	test.use({ reducedMotion: 'no-preference' });

	test('Notes to Settings moves the content and the marker, a tab only the tab', async ({
		page
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await recordTransitions(page);
		await signUp(page, `e2e-transition-${Date.now()}@example.test`);
		await page.waitForLoadState('networkidle');
		const nav = mainNav(page);

		await test.step('the first load starts no transition', async () => {
			expect(await started(page)).toEqual([]);
			await expect(nav.getByRole('link', { name: 'Notes' }).getByTestId('nav-marker')).toHaveCount(
				1
			);
		});

		await test.step('Notes to Settings: the content area and the marker', async () => {
			await nav.getByRole('link', { name: 'Settings' }).click();
			await expect(page).toHaveURL(/\/settings\/connections$/);
			expect(await started(page)).toEqual([
				{ kind: 'section', main: 'page', inner: 'none', marker: 'nav-marker', line: 'none' }
			]);
			await expectSettled(page);
			await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
			await expect(
				nav.getByRole('link', { name: 'Settings' }).getByTestId('nav-marker')
			).toHaveCount(1);
			await expect(nav.getByRole('link', { name: 'Notes' }).getByTestId('nav-marker')).toHaveCount(
				0
			);
			await expectSkipLink(page);
		});

		await test.step('another tab: only the tab content, the marker stays', async () => {
			await settingsTab(page, 'Sharing').click();
			await expect(page).toHaveURL(/\/settings\/sharing$/);
			expect((await started(page))[1]).toEqual({
				kind: 'inner',
				main: 'none',
				inner: 'page',
				marker: 'none',
				line: 'none'
			});
			await expectSettled(page);
			await expect(settingsTab(page, 'Sharing')).toHaveAttribute('aria-current', 'page');
		});

		await test.step('back to Notes, then the recycle bin from the sidebar', async () => {
			await nav.getByRole('link', { name: 'Notes' }).click();
			await expect(page).toHaveURL(/\/notes$/);
			expect((await started(page))[2]).toMatchObject({
				kind: 'section',
				main: 'page',
				line: 'none'
			});
			await expectSettled(page);

			await page.getByTestId('notes-card').getByRole('link', { name: 'Recycle bin' }).click();
			await expect(page).toHaveURL(/\/trash$/);
			expect((await started(page))[3]).toEqual({
				kind: 'inner',
				main: 'none',
				inner: 'page',
				marker: 'none',
				line: 'none'
			});
			await expectSettled(page);
			await expect(page.getByTestId('notes-card')).toBeVisible();
			await expectSkipLink(page);
		});

		await test.step('to the homepage by the logo: the content moves, the line stays', async () => {
			const line = page.getByTestId('site-header').getByTestId('logo-line');
			const before = (await line.boundingBox())!;
			await page.getByTestId('site-header').getByRole('link', { name: /home$/ }).click();
			await expect(page).toHaveURL(/\/$/);
			expect((await started(page))[4]).toMatchObject({
				kind: 'section',
				main: 'page',
				line: 'none'
			});
			await expectSettled(page);
			// The same header on the homepage (decision 0072): the line is there, where it was.
			await expect(line).toBeVisible();
			const after = (await line.boundingBox())!;
			for (const key of ['x', 'y', 'width', 'height'] as const) {
				expect(Math.abs(after[key] - before[key]), key).toBeLessThanOrEqual(1);
			}
		});
	});

	test('without the View Transitions API the pages swap at once and work', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.addInitScript(() => {
			Object.defineProperty(Document.prototype, 'startViewTransition', {
				value: undefined,
				configurable: true
			});
		});
		await signUp(page, `e2e-transition-none-${Date.now()}@example.test`);
		await page.waitForLoadState('networkidle');

		await mainNav(page).getByRole('link', { name: 'Settings' }).click();
		await expect(page).toHaveURL(/\/settings\/connections$/);
		await expectSettled(page);
		await settingsTab(page, 'Sharing').click();
		await expect(page).toHaveURL(/\/settings\/sharing$/);
		await expectSettled(page);
		await expectSkipLink(page);
	});
});

test('with reduced motion the pages swap at once', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await recordTransitions(page);
	await signUp(page, `e2e-transition-reduced-${Date.now()}@example.test`);
	await page.waitForLoadState('networkidle');
	const nav = mainNav(page);

	await nav.getByRole('link', { name: 'Settings' }).click();
	await expect(page).toHaveURL(/\/settings\/connections$/);
	await expectSettled(page);
	await settingsTab(page, 'Sharing').click();
	await expect(page).toHaveURL(/\/settings\/sharing$/);
	await expectSettled(page);
	await nav.getByRole('link', { name: 'Notes' }).click();
	await expect(page).toHaveURL(/\/notes$/);
	await expectSettled(page);
	await expect(nav.getByRole('link', { name: 'Notes' }).getByTestId('nav-marker')).toHaveCount(1);
	expect(await started(page)).toEqual([]);
	await expectSkipLink(page);
});
