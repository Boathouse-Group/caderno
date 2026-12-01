import type { Browser, BrowserContext, Page, TestInfo } from '@playwright/test';
import { axeFindings, describeFindings, type AxeFinding } from './axe';

/** The widths of the accessibility audit (`accessibility*.e2e.ts`). */
export const WIDTHS = [
	{ width: 1440, height: 900 },
	{ width: 390, height: 844 }
] as const;

export type Found = AxeFinding;

/** Runs axe on the page as it is and adds its violations to `found`. */
export async function audit(page: Page, label: string, found: Found[]): Promise<void> {
	found.push(...(await axeFindings(page, label)));
}

/** The failure message, with every finding attached to the test as JSON. */
export function report(found: Found[], info: TestInfo): string {
	void info.attach('axe-violations.json', {
		body: JSON.stringify(found, null, 2),
		contentType: 'application/json'
	});
	return describeFindings(found);
}

type StorageState = Awaited<ReturnType<BrowserContext['storageState']>>;

/** A context in Portuguese, the language most people read the pages in. */
export async function portuguese(browser: Browser, baseURL: string, state?: StorageState) {
	const context = await browser.newContext({ locale: 'pt-PT', storageState: state });
	await context.addCookies([{ name: 'PARAGLIDE_LOCALE', value: 'pt-pt', url: baseURL }]);
	return context;
}
