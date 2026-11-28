import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

/** The rules every page passes: WCAG 2.1 levels A and AA. */
export const WCAG_RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

export interface AxeFinding {
	page: string;
	rule: string;
	impact: string;
	help: string;
	targets: string[];
}

/** Runs axe on the page as it is now and returns its violations, labelled with `label`. */
export async function axeFindings(page: Page, label: string): Promise<AxeFinding[]> {
	await page.waitForLoadState('networkidle');
	const run = () => new AxeBuilder({ page }).withTags(WCAG_RULES).analyze();
	// In development Vite may reload a page once while it optimises a dependency.
	const result = await run().catch(async () => {
		await page.waitForLoadState('networkidle');
		return run();
	});
	return result.violations.map((v) => ({
		page: label,
		rule: v.id,
		impact: v.impact ?? '',
		help: v.help,
		targets: v.nodes.slice(0, 5).map((n) => n.target.join(' '))
	}));
}

/** One readable line per finding, for the failure message. */
export function describeFindings(found: AxeFinding[]): string {
	return found
		.map((f) => `${f.page}: ${f.rule} (${f.impact}) ${f.help}\n    ${f.targets.join('\n    ')}`)
		.join('\n');
}
