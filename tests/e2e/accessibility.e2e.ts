import { expect, test } from './helpers/test';
import { audit, portuguese, report, WIDTHS, type Found } from './helpers/accessibility';

/**
 * The automated accessibility audit, signed out: axe with the WCAG 2.1 A and AA rules on every
 * public page, at 1440 and 390 px wide, in pt-PT. Every violation fails the test, listed with
 * its page. The signed-in pages are in `accessibility-signed-in.e2e.ts`.
 */

test.describe.configure({ mode: 'parallel', timeout: 600_000 });

const publicPages = [
	'/',
	'/precos',
	'/comparar',
	'/usos/projetos',
	'/usos/trabalho',
	'/equipas',
	'/consultores',
	'/empresas',
	'/self-hosted',
	'/fundadores',
	'/convite/not-a-code',
	'/migrar',
	'/voltar',
	'/modelos/personal-project',
	'/modelos/llm-wiki',
	'/privacidade',
	'/termos',
	'/ajuda/conector',
	'/ligar/claude',
	'/ligar/chatgpt',
	'/ligar/cursor',
	'/ligar/claude-code',
	'/ligar/gemini',
	'/ligar/antigravity',
	'/ligar/github-copilot',
	'/ligar/codex',
	'/ligar/perplexity',
	'/ligar/mistral-vibe',
	'/ligar/terminal-agents',
	'/ligar/gemini-enterprise',
	'/login',
	'/login/review',
	'/account-deleted',
	'/modelos/unknown'
];

for (const size of WIDTHS) {
	test(`at ${size.width} px, signed out, every public page passes axe`, async ({
		browser,
		baseURL
	}, info) => {
		const context = await portuguese(browser, baseURL!);
		const page = await context.newPage();
		await page.setViewportSize(size);
		const found: Found[] = [];
		for (const path of publicPages) {
			await page.goto(path);
			await audit(page, path, found);
		}
		await test.step('the sign-in form with an error, then sent', async () => {
			await page.goto('/login', { waitUntil: 'networkidle' });
			await page.locator('input[name="email"]').fill('not-an-email');
			await page.locator('form:has(input[name="email"]) button[type="submit"]').click();
			await audit(page, '/login (invalid email)', found);
			await page.locator('input[name="email"]').fill(`e2e-a11y-out-${Date.now()}@example.test`);
			await page.locator('form:has(input[name="email"]) button[type="submit"]').click();
			await expect(page.locator('[role="status"] h1')).toBeVisible();
			await audit(page, '/login (sent)', found);
		});
		await test.step('the review sign-in with a wrong password', async () => {
			await page.goto('/login/review', { waitUntil: 'networkidle' });
			await page.locator('input[name="email"]').fill('someone@example.test');
			await page.locator('input[name="password"]').fill('wrong-password');
			await page.locator('form:has(input[name="password"]) button[type="submit"]').click();
			await expect(page.getByTestId('review-login-error')).toBeVisible();
			await audit(page, '/login/review (refused)', found);
		});
		await context.close();
		expect(found, report(found, info)).toEqual([]);
	});
}
