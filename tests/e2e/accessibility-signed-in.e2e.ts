import { expect, test, type Browser, type Page } from './helpers/test';
import {
	ACCESSIBILITY_CALLBACK_PORT,
	loadPeople,
	type People
} from './helpers/accessibility-people';
import { audit, portuguese, report, WIDTHS, type Found } from './helpers/accessibility';
import { sql } from './helpers/database';
import { BrowserOAuthProvider, startAuthorization } from './helpers/mcp-client';

/**
 * The automated accessibility audit, signed in: axe with the WCAG 2.1 A and AA rules on every
 * page a person reaches, at 1440 and 390 px wide, in pt-PT, as four people the setup project
 * made once (`accessibility.setup.ts`). Dialogs and the editor are audited open. Each person
 * at each width is a test of its own, so they run side by side. Every violation fails the
 * test, listed with its page.
 */

test.describe.configure({ mode: 'parallel', timeout: 300_000 });

let people: People;
test.beforeAll(() => {
	people = loadPeople();
});

/** A page of the person in `state`, in Portuguese, at `size`. */
async function pageAs(
	browser: Browser,
	baseURL: string,
	state: People['owner'],
	size: (typeof WIDTHS)[number]
) {
	const context = await portuguese(browser, baseURL, state);
	const page = await context.newPage();
	await page.setViewportSize(size);
	return page;
}

/** Opens each path and audits it. */
async function auditPaths(page: Page, paths: string[], found: Found[], suffix = '') {
	for (const path of paths) {
		await page.goto(path);
		await audit(page, `${path}${suffix}`, found);
	}
}

for (const size of WIDTHS) {
	test.describe(`at ${size.width} px`, () => {
		test('the owner: notes, dialogs, editor, settings, consent', async ({
			browser,
			baseURL
		}, info) => {
			const found: Found[] = [];
			const page = await pageAs(browser, baseURL!, people.owner, size);
			await auditPaths(
				page,
				[
					'/notes',
					'/notes/Projetos/Plano.md',
					'/folder/Projetos',
					'/search',
					'/search?q=Plano',
					'/search?q=inexistente',
					'/history/Projetos/Plano.md',
					'/trash',
					'/shared',
					'/folder/Skills',
					'/skills/note-conventions',
					'/skills/note-conventions/edit',
					'/settings/connections',
					'/settings/folders',
					'/settings/sharing',
					'/settings/activity',
					'/settings/sign-in',
					'/settings/data',
					'/settings/data/delete',
					'/settings/plan',
					'/settings/team',
					'/notes/Nao/existe.md'
				],
				found
			);

			await page.goto('/notes/Projetos/Plano.md?edit', { waitUntil: 'networkidle' });
			await expect(page.locator('.cm-content')).toBeVisible();
			await audit(page, 'note editor', found);

			// On a phone New note and New folder wait behind the list button.
			for (const [path, testid, label, opener] of [
				['/notes/Projetos/Plano.md', 'new-note', 'new note dialog', 'notes-list-toggle'],
				['/notes/Projetos/Plano.md', 'new-folder', 'new folder dialog', 'notes-list-toggle'],
				['/notes/Projetos/Plano.md', 'note-rename', 'rename note dialog', null],
				['/notes/Projetos/Plano.md', 'note-delete', 'delete note dialog', null],
				['/folder/Projetos', 'folder-rename', 'rename folder dialog', null],
				['/folder/Projetos', 'folder-delete', 'delete folder dialog', null]
			] as const) {
				await page.goto(path, { waitUntil: 'networkidle' });
				if (opener && (await page.getByTestId(opener).isVisible())) {
					await page.getByTestId(opener).click();
					await audit(page, `${label}, opened from ${opener}`, found);
				}
				await page.getByTestId(testid).click();
				await expect(page.locator('[role="dialog"], [role="alertdialog"]')).toBeVisible();
				await audit(page, label, found);
			}

			await test.step('the consent page of an assistant', async () => {
				// Only the redirect address: the flow stops at the consent page.
				const redirect = `http://127.0.0.1:${ACCESSIBILITY_CALLBACK_PORT}/callback`;
				const assistant = new BrowserOAuthProvider(redirect, 'Outro assistente');
				const url = await startAuthorization(new URL('/mcp', baseURL), assistant);
				await page.goto(url.href);
				await expect(page).toHaveURL(/\/connect\?/);
				await audit(page, '/connect', found);
			});
			await page.context().close();
			expect(found, report(found, info)).toEqual([]);
		});

		test('the friend: a paid plan and its cancellation', async ({ browser, baseURL }, info) => {
			const found: Found[] = [];
			const page = await pageAs(browser, baseURL!, people.friend, size);
			await auditPaths(page, ['/settings/plan', '/settings/plan/cancel', '/shared'], found);
			await page.context().close();
			expect(found, report(found, info)).toEqual([]);
		});

		test('someone new: every empty state', async ({ browser, baseURL }, info) => {
			const found: Found[] = [];
			const page = await pageAs(browser, baseURL!, people.fresh, size);
			await auditPaths(
				page,
				[
					'/notes',
					'/trash',
					'/shared',
					'/search?q=nada',
					// Before the person has a skill: the built-in ones, and no folder written.
					'/folder/Skills',
					'/settings/connections',
					'/settings/folders',
					'/settings/sharing',
					'/settings/activity',
					'/settings/sign-in',
					'/settings/plan',
					'/settings/plan?team'
				],
				found,
				' (empty)'
			);
			await page.goto('/settings/plan', { waitUntil: 'networkidle' });
			await page.getByTestId('open-team-offer').click();
			await expect(page.getByTestId('team-offer-dialog')).toBeVisible();
			await audit(page, 'team offer dialog', found);
			const [prefs] = await sql<{ unsubscribe_token: string }>(
				`select unsubscribe_token from email_preference
				 where user_id = (select id from "user" where email = $1)`,
				[people.freshEmail]
			);
			await page.goto(`/email/unsubscribe/${prefs.unsubscribe_token}`);
			await audit(page, '/email/unsubscribe', found);
			await page.goto(`/email/unsubscribe/${prefs.unsubscribe_token}?list=releases`);
			await audit(page, '/email/unsubscribe?list=releases', found);
			await page.context().close();
			expect(found, report(found, info)).toEqual([]);
		});
	});
}

/**
 * The Admin tab, as an admin, with the owner's account open: one test for both widths, since
 * the person is an admin only while it runs.
 */
test('the Admin tab, as an admin', async ({ browser, baseURL }, info) => {
	const found: Found[] = [];
	await sql(`insert into admin (user_id, source) values ($1, 'admin')`, [people.adminId]);
	try {
		for (const size of WIDTHS) {
			const page = await pageAs(browser, baseURL!, people.admin, size);
			await auditPaths(
				page,
				['/settings/admin', `/settings/admin?q=e2e&account=${people.ownerId}`],
				found,
				` at ${size.width} px`
			);
			await page.context().close();
		}
	} finally {
		await sql('delete from admin where user_id = $1', [people.adminId]);
	}
	expect(found, report(found, info)).toEqual([]);
});
