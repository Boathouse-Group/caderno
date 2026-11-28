import type { Page } from '@playwright/test';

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
