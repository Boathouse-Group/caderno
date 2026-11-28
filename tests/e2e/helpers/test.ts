import { test as base, expect, type BrowserContext } from '@playwright/test';

// Everything else (expect, types) as Playwright has it; `test` below takes its place.
export * from '@playwright/test';

/** Chrome reports a blocked script, style, image or connection in the console with these words. */
const VIOLATION = /Content Security Policy|Content-Security-Policy/i;

/**
 * Playwright's `test`, failing any test during which a page broke the Content-Security-Policy:
 * in the test's own page and in every context it opens. Every end-to-end test imports it.
 */
export const test = base.extend<{ cspGuard: void }>({
	cspGuard: [
		async ({ context, browser }, use) => {
			const found: string[] = [];
			const watch = (c: BrowserContext) =>
				c.on('console', (msg) => {
					if (VIOLATION.test(msg.text())) found.push(`${msg.location().url}: ${msg.text()}`);
				});
			watch(context);
			const newContext = browser.newContext.bind(browser);
			browser.newContext = async (...args) => {
				const created = await newContext(...args);
				watch(created);
				return created;
			};
			try {
				await use();
			} finally {
				browser.newContext = newContext;
			}
			expect(found, 'Content-Security-Policy violations in the browser console').toEqual([]);
		},
		{ auto: true }
	]
});
