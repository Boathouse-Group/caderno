import { expect, test, type Page } from './helpers/test';
import { sql } from './helpers/database';
import { createTokenInUi, signUp } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';

/**
 * At 390 px wide, in pt-PT: no page scrolls sideways, nothing is cut off, every control is
 * at least 44 px in both directions, and the editor works. Each page leaves a full-page
 * screenshot in the test output for review.
 */

const PHONE = { width: 390, height: 844 };

/**
 * Interactive elements cut off at the right edge, or smaller than 44 × 44 px (links inside
 * running text left out).
 */
function smallTargets(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const small: string[] = [];
		const selector =
			'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex="0"]';
		for (const el of document.querySelectorAll<HTMLElement>(selector)) {
			const box = el.getBoundingClientRect();
			// Hidden, visually hidden (the skip link, the inputs inside cards and rows) or a trap
			// for bots placed off the screen.
			if (
				box.width <= 1 ||
				box.height <= 1 ||
				box.right <= 0 ||
				getComputedStyle(el).visibility === 'hidden' ||
				el.closest('[aria-hidden="true"]')
			) {
				continue;
			}
			// WCAG 2.5.8 exempts links inside a sentence; a checkbox's whole row is its target.
			if (el.tagName === 'A' && el.closest('p, .prose, dd, td')) continue;
			if (el.matches('input[type="checkbox"]')) continue;
			if (el.closest('.cm-editor')) continue;
			if (box.right > window.innerWidth + 0.5) {
				const name = (el.innerText || el.getAttribute('aria-label') || el.tagName).trim();
				small.push(`${el.tagName.toLowerCase()} "${name.slice(0, 40)}" cut off at the right`);
			} else if (box.width < 43.5 || box.height < 43.5) {
				const name = (el.innerText || el.getAttribute('aria-label') || el.tagName).trim();
				small.push(
					`${el.tagName.toLowerCase()} "${name.slice(0, 40)}" ${Math.round(box.width)}×${Math.round(box.height)}`
				);
			}
		}
		return small;
	});
}

async function check(page: Page, path: string, label = path): Promise<void> {
	await page.goto(path, { waitUntil: 'networkidle' });
	await expect(page.locator('h1').first()).toBeVisible();
	const width = await page.evaluate(() => document.documentElement.scrollWidth);
	const usable = await page.evaluate(() => document.documentElement.getBoundingClientRect().width);
	expect.soft(width, `${label} scrolls sideways`).toBeLessThanOrEqual(usable);
	expect.soft(await smallTargets(page), `${label} small targets`).toEqual([]);
	const slug = label.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home';
	await page.screenshot({ path: test.info().outputPath(`phone-${slug}.png`), fullPage: true });
}

test.use({ viewport: PHONE, locale: 'pt-PT' });

test.beforeEach(async ({ context, baseURL }) => {
	await context.addCookies([{ name: 'PARAGLIDE_LOCALE', value: 'pt-pt', url: baseURL! }]);
});

test('public pages fit a phone', async ({ page }) => {
	test.setTimeout(240_000);
	for (const path of [
		'/',
		'/precos',
		'/self-hosted',
		'/empresas',
		'/migrar',
		'/modelos/llm-wiki',
		'/ligar/claude-code',
		'/ajuda/conector',
		'/privacidade',
		'/login',
		'/login/review',
		'/account-deleted',
		'/account-deleted?email=failed'
	]) {
		await check(page, path);
	}
});

test('the page to delete the account fits a phone, also for a person who sees a refusal', async ({
	page,
	context,
	baseURL
}) => {
	test.setTimeout(180_000);
	const stamp = Date.now();
	const email = `e2e-phone-delete-${stamp}@example.test`;
	const guest = `e2e-phone-guest-${stamp}@example.test`;
	const userId = async (address: string) =>
		(await sql<{ id: string }>('select id from "user" where email = $1', [address]))[0].id;
	// The setup helpers read English labels.
	await context.addCookies([{ name: 'PARAGLIDE_LOCALE', value: 'en', url: baseURL! }]);
	await signUp(page, guest);
	await context.clearCookies();
	await context.addCookies([{ name: 'PARAGLIDE_LOCALE', value: 'en', url: baseURL! }]);
	await signUp(page, email);
	await context.addCookies([{ name: 'PARAGLIDE_LOCALE', value: 'pt-pt', url: baseURL! }]);

	await check(page, '/settings/data/delete', 'delete account');

	// A shared folder someone accepted and the admin role: two refusals, a link each.
	const [f] = await sql<{ id: string }>(
		`insert into folder (owner_id, path) values ($1, 'Partilhada') returning id`,
		[await userId(email)]
	);
	await sql(
		`insert into share (folder_id, owner_id, grantee_email, grantee_id, access, status, mount_name)
		values ($1, $2, $3, $4, 'read', 'accepted', 'Partilhada')`,
		[f.id, await userId(email), guest, await userId(guest)]
	);
	await sql(`insert into admin (user_id, source) values ($1, 'admin') on conflict do nothing`, [
		await userId(email)
	]);
	await check(page, '/settings/data/delete', 'delete account refused');
	await expect(page.getByTestId('delete-refused').getByRole('link')).toHaveCount(2);
	await sql('delete from admin where user_id = $1', [await userId(email)]);
});

test('the notebook and the settings fit a phone, and the editor works', async ({
	page,
	context,
	baseURL
}) => {
	test.setTimeout(300_000);
	// The setup helpers read English labels.
	await context.addCookies([{ name: 'PARAGLIDE_LOCALE', value: 'en', url: baseURL! }]);
	await signUp(page, `e2e-phone-${Date.now()}@example.test`);
	const token = await createTokenInUi(page, 'Telemóvel');
	await context.addCookies([{ name: 'PARAGLIDE_LOCALE', value: 'pt-pt', url: baseURL! }]);
	const client = await connectWithToken(new URL('/mcp', baseURL), token);
	const long = 'umapalavramuitolongaquenaocabenumtelemovel'.repeat(3);
	await client.callTool({
		name: 'write_note',
		arguments: {
			path: 'Projetos/Casa/Obras na cozinha.md',
			content: `---\ntags: [casa]\n---\n# Obras na cozinha\n\nOrçamento fechado. ${long}\n\n| Opção | Preço | Prazo | Notas |\n| --- | --- | --- | --- |\n| A | 1000 | 2 semanas | ${long} |\n\n\`\`\`\nnpx um-comando-muito-comprido --com --muitas --opcoes --que --nao --cabem\n\`\`\`\n`
		}
	});
	await client.close();

	for (const path of [
		'/notes',
		'/notes/Projetos/Casa/Obras%20na%20cozinha.md',
		'/folder/Projetos',
		'/search?q=cozinha',
		'/history/Projetos/Casa/Obras%20na%20cozinha.md',
		'/trash',
		'/shared',
		'/settings/connections',
		'/settings/folders',
		'/settings/sharing',
		'/settings/skills',
		'/settings/activity',
		'/settings/sign-in',
		'/settings/data',
		'/settings/plan',
		'/settings/plan?team'
	]) {
		await check(page, path);
	}

	await test.step('the list of notes opens and closes on a phone', async () => {
		await page.goto('/notes/Projetos/Casa/Obras%20na%20cozinha.md', { waitUntil: 'networkidle' });
		// The phone's button; the wide layout's collapse button controls the same panel.
		const toggle = page.getByTestId('notes-list-toggle');
		await expect(toggle).toHaveAttribute('aria-controls', 'notes-panel');
		await expect(page.locator('#notes-sidebar')).toBeHidden();
		await expect(page.getByTestId('new-note')).toBeHidden();
		await toggle.click();
		await expect(page.locator('#notes-sidebar')).toBeVisible();
		await expect(page.getByTestId('new-note')).toBeVisible();
		await expect(toggle).toHaveAttribute('aria-expanded', 'true');
	});

	await test.step('the editor fits, takes text and saves', async () => {
		await page.goto('/notes/Projetos/Casa/Obras%20na%20cozinha.md?edit', {
			waitUntil: 'networkidle'
		});
		const editor = page.locator('.cm-content');
		await expect(editor).toBeFocused();
		const box = (await page.locator('.cm-editor').boundingBox())!;
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
		await page.keyboard.press('Control+End');
		await page.keyboard.type('\nEscrito no telemóvel.');
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			PHONE.width
		);
		expect(await smallTargets(page)).toEqual([]);
		await page.screenshot({ path: test.info().outputPath('phone-editor.png'), fullPage: true });
		const save = page.locator('form[action="?/save"] button[type="submit"]');
		await save.scrollIntoViewIfNeeded();
		await save.click();
		await expect(page.getByTestId('note-content')).toContainText('Escrito no telemóvel.');
	});

	await test.step('a dialog fits a phone', async () => {
		await page.getByTestId('note-rename').click();
		const dialog = page.getByTestId('rename-note-dialog');
		await expect(dialog).toBeVisible();
		const box = (await dialog.boundingBox())!;
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
		expect(await smallTargets(page)).toEqual([]);
		await page.screenshot({ path: test.info().outputPath('phone-dialog.png') });
	});
});
