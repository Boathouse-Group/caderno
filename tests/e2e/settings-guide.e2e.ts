import type { Locator, Page } from '@playwright/test';
import { expect, test } from './helpers/test';
import { axeFindings, describeFindings, type AxeFinding } from './helpers/axe';
import { signIn } from './helpers/flows';

/**
 * The guide in the settings: the person chooses the assistant and its steps appear, with the
 * notebook's MCP address filled in and ready to copy. The steps come from the same source as
 * the public page at /ligar/<client>, the choice is a plain link that works without
 * JavaScript, and the tab keeps its tokens and manual OAuth clients. With no connection the
 * page opens straight on this guide, with Claude chosen.
 */

/** Every assistant with a guide, with its display name (GUIDE_CLIENTS and guideName). */
const ASSISTANTS = [
	{ client: 'claude', name: 'Claude' },
	{ client: 'chatgpt', name: 'ChatGPT' },
	{ client: 'cursor', name: 'Cursor' },
	{ client: 'claude-code', name: 'Claude Code' },
	{ client: 'gemini', name: 'Gemini' },
	{ client: 'antigravity', name: 'Antigravity' },
	{ client: 'github-copilot', name: 'GitHub Copilot' },
	{ client: 'codex', name: 'Codex' },
	{ client: 'perplexity', name: 'Perplexity' },
	{ client: 'mistral-vibe', name: 'Mistral Vibe' },
	{ client: 'terminal-agents', name: 'Terminal coding agents' },
	{ client: 'gemini-enterprise', name: 'Gemini Enterprise' }
] as const;

/**
 * The assistants whose guide is opened, copied and compared with the public page: the default
 * one, one with a command and the one with its own address field. Every guide comes from the
 * same component and source on both pages (`ConnectionGuide`, `connectionGuide`).
 */
const OPENED = ['claude', 'claude-code', 'gemini-enterprise'];

const choices = (page: Page) =>
	page.getByTestId('settings-guide').getByRole('list', { name: 'Choose your assistant' });

/** The texts of every numbered step of a guide, without the settings' own "create" links. */
async function stepTexts(scope: Locator): Promise<string[]> {
	return scope.locator('[data-testid="guide-section"] ol > li p').evaluateAll((items) =>
		items.map((p) =>
			Array.from(p.childNodes)
				// The step's own text; not the settings' links, nor Svelte's hydration comments.
				.filter((node) => node.nodeType === Node.TEXT_NODE)
				.map((node) => node.textContent ?? '')
				.join('')
				.replace(/\s+/g, ' ')
				.trim()
		)
	);
}

/** The MCP address field of a guide: the top box, or Gemini Enterprise's own field. */
function addressField(scope: Locator | Page, client: string): Locator {
	const label = client === 'gemini-enterprise' ? 'MCP Server URL' : 'Your connector link';
	return scope.getByRole('textbox', { name: label, exact: true });
}

test('in the settings, every assistant is a choice and its guide is the same as the public page', async ({
	page,
	context,
	baseURL
}) => {
	test.setTimeout(180_000);
	await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
	await signIn(page, `e2e-settings-guide-${Date.now()}@example.test`);
	const mcpUrl = new URL('/mcp', baseURL).href;

	await page.goto('/settings/connections', { waitUntil: 'networkidle' });
	const section = page.getByTestId('settings-guide');
	await expect(
		section.getByRole('heading', { level: 2, name: 'Connect an assistant' })
	).toBeVisible();

	await test.step('with no connection the page opens on the guide, with Claude chosen', async () => {
		await expect(page).toHaveURL(/\/settings\/connections$/);
		await expect(page.getByRole('region', { name: 'Connected assistants' })).toHaveCount(0);
		await expect(page.getByRole('heading', { level: 2, name: 'Connected assistants' })).toHaveCount(
			0
		);
		await expect(page.getByText('No assistant connected yet')).toHaveCount(0);
		// The first block of the page, and the only copy of the connector link.
		await expect(
			page.getByTestId('settings-page').getByRole('heading', { level: 2 }).first()
		).toHaveText('Connect an assistant');
		await expect(addressField(page, 'claude')).toHaveCount(1);
		await expect(addressField(page, 'claude')).toHaveValue(mcpUrl);
		await expect(choices(page).getByRole('link', { name: 'Claude', exact: true })).toHaveAttribute(
			'aria-current',
			'true'
		);
		await expect(choices(page).locator('[aria-current]')).toHaveCount(1);
		await expect(section.getByRole('heading', { level: 3 })).toHaveText(/^Connect Claude to /);
		expect((await stepTexts(section)).length, "Claude's steps").toBeGreaterThan(0);
		// With no connection, there is no revoked line either.
		await expect(page.getByTestId('revoked-connections')).toHaveCount(0);
		// Every assistant is a choice.
		await expect(choices(page).getByRole('link')).toHaveCount(ASSISTANTS.length);
		for (const { name } of ASSISTANTS) {
			await expect(choices(page).getByRole('link', { name, exact: true })).toBeVisible();
		}
	});

	for (const { client, name } of ASSISTANTS.filter((a) => OPENED.includes(a.client))) {
		await test.step(name, async () => {
			await page.goto('/settings/connections', { waitUntil: 'networkidle' });
			const link = choices(page).getByRole('link', { name, exact: true });
			await link.click();
			await expect(page).toHaveURL(new RegExp(`\\?assistant=${client}#connect-assistant$`));
			await expect(link).toHaveAttribute('aria-current', 'true');
			await expect(choices(page).locator('[aria-current]')).toHaveCount(1);

			const title = section.getByRole('heading', { level: 3 }).first();
			await expect(title).toHaveText(new RegExp(`^Connect ${name} to `));
			const field = addressField(section, client);
			await expect(field).toHaveValue(mcpUrl);
			const box = section
				.locator('[data-slot="field"]')
				.filter({ has: addressField(page, client) });
			await box.getByRole('button', { name: 'Copy', exact: true }).click();
			await expect(box.getByRole('button', { name: 'Copied', exact: true })).toBeVisible();
			expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(mcpUrl);

			const inSettings = await stepTexts(section);
			const titleText = (await title.textContent())!.trim();
			await page.goto(`/ligar/${client}`, { waitUntil: 'networkidle' });
			await expect(page.getByRole('heading', { level: 1 })).toHaveText(titleText);
			const onPublicPage = await stepTexts(page.locator('main'));
			expect(onPublicPage.length, 'steps on the public page').toBeGreaterThan(0);
			expect(inSettings).toEqual(onPublicPage);
		});
	}

	await test.step('a step that needs a token or a client links to its form', async () => {
		await page.goto('/settings/connections?assistant=antigravity', { waitUntil: 'networkidle' });
		await section.getByTestId('guide-create-token').first().click();
		await expect(page).toHaveURL(/#token-new$/);
		await expect(page.locator('#token-new')).toBeInViewport();

		await page.goto('/settings/connections?assistant=gemini-enterprise', {
			waitUntil: 'networkidle'
		});
		await section.getByTestId('guide-create-client').click();
		await expect(page).toHaveURL(/#client-new$/);
		await expect(page.locator('#client-new')).toBeInViewport();
		// Gemini's link to the Gemini Enterprise guide stays in the settings.
		await page.goto('/settings/connections?assistant=gemini', { waitUntil: 'networkidle' });
		await section.getByRole('link', { name: /Gemini Enterprise at work/ }).click();
		await expect(page).toHaveURL(/\?assistant=gemini-enterprise#connect-assistant$/);
	});

	await test.step('the keyboard chooses, and the focus stays on the choice', async () => {
		await page.goto('/settings/connections', { waitUntil: 'networkidle' });
		const link = choices(page).getByRole('link', { name: 'Cursor', exact: true });
		await link.focus();
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(/\?assistant=cursor/);
		await expect(link).toBeFocused();
		await expect(section.locator('pre')).toContainText(mcpUrl);
	});

	await test.step('the connections, tokens and manual clients are still there', async () => {
		await page.goto('/settings/connections?assistant=claude', { waitUntil: 'networkidle' });
		// "Connected assistants" shows only once there is a connection (settings.e2e.ts).
		for (const heading of ['Access tokens', 'OAuth clients']) {
			await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible();
		}
		await expect(page.locator('form[action="?/createToken"]')).toBeVisible();
		await expect(page.locator('form[action="?/createClient"]')).toBeVisible();
	});

	const found: AxeFinding[] = [];
	await test.step('axe at 390 and 1440 px, with a guide open', async () => {
		for (const width of [390, 1440]) {
			await page.setViewportSize({ width, height: width > 600 ? 900 : 844 });
			for (const client of ['antigravity', 'gemini-enterprise']) {
				await page.goto(`/settings/connections?assistant=${client}`, { waitUntil: 'networkidle' });
				await expect(section.getByTestId('guide-title')).toBeVisible();
				if (width === 390) {
					await expect
						.poll(() => page.evaluate(() => document.documentElement.scrollWidth))
						.toBeLessThanOrEqual(390);
				}
				await page.screenshot({
					path: test.info().outputPath(`settings-guide-${client}-${width}.png`),
					fullPage: true
				});
				found.push(...(await axeFindings(page, `settings guide ${client} at ${width}`)));
			}
		}
		expect(found, describeFindings(found)).toEqual([]);
	});
});

test('without JavaScript the choice still opens the guide', async ({ page, browser, baseURL }) => {
	await signIn(page, `e2e-settings-guide-plain-${Date.now()}@example.test`);
	const plain = await browser.newContext({
		baseURL,
		storageState: await page.context().storageState(),
		javaScriptEnabled: false
	});
	try {
		const plainPage = await plain.newPage();
		await plainPage.goto('/settings/connections');
		// Without a query, and without scripts, Claude's steps are already there.
		const claude = plainPage.getByTestId('settings-guide');
		await expect(claude.getByRole('heading', { level: 3 })).toHaveText(/^Connect Claude to /);
		await expect(addressField(claude, 'claude')).toHaveValue(new URL('/mcp', baseURL).href);
		await expect(
			choices(plainPage).getByRole('link', { name: 'Claude', exact: true })
		).toHaveAttribute('aria-current', 'true');
		await choices(plainPage).getByRole('link', { name: 'Antigravity', exact: true }).click();
		await expect(plainPage).toHaveURL(/\?assistant=antigravity#connect-assistant$/);
		const section = plainPage.getByTestId('settings-guide');
		await expect(section.getByRole('heading', { level: 3 })).toHaveText(/^Connect Antigravity to /);
		await expect(addressField(section, 'antigravity')).toHaveValue(new URL('/mcp', baseURL).href);
		await expect(section.getByRole('heading', { level: 4, name: 'Gemini CLI' })).toBeVisible();
		await expect(
			choices(plainPage).getByRole('link', { name: 'Antigravity', exact: true })
		).toHaveAttribute('aria-current', 'true');
		await section.getByTestId('guide-create-token').first().click();
		await expect(plainPage).toHaveURL(/#token-new$/);
	} finally {
		await plain.close();
	}
});
