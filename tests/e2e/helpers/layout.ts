import { test, type Page } from '@playwright/test';

/**
 * A full-page screenshot in the test's output, for a person to look at, taken only when
 * E2E_SCREENSHOTS is set: it checks nothing, so the usual run skips its time.
 */
export async function reviewScreenshot(page: Page, name: string, fullPage = true): Promise<void> {
	if (!process.env.E2E_SCREENSHOTS) return;
	await page.screenshot({ path: test.info().outputPath(name), fullPage });
}

/**
 * The width the page lays out in: the viewport minus the room `scrollbar-gutter: stable` keeps
 * for the scrollbar. `html` is as wide as that room leaves it, so this is 15 px under the
 * viewport where the scrollbar has width and the whole viewport where it has none (overlay
 * scrollbars). `clientWidth` and `innerWidth` do not follow the gutter when the scrollbar is
 * hidden, which is how the browser runs in CI.
 */
export function usableWidth(page: Page): Promise<number> {
	return page.evaluate(() => document.documentElement.getBoundingClientRect().width);
}
