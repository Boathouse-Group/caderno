import {
	expect,
	test,
	type Browser,
	type BrowserContext,
	type Page,
	type TestInfo
} from './helpers/test';
import { axeFindings, describeFindings, type AxeFinding } from './helpers/axe';
import { CallbackServer } from './helpers/callback-server';
import { sql } from './helpers/database';
import {
	authorizeInBrowser,
	createTokenInUi,
	shareFolder,
	signUp,
	startTeamTrial
} from './helpers/flows';
import {
	BrowserOAuthProvider,
	connectWithToken,
	finishAuthorization,
	startAuthorization
} from './helpers/mcp-client';

/**
 * The automated accessibility audit: axe with the WCAG 2.1 A and AA rules on every page a
 * person reaches, signed out and signed in, at 1440 and 390 px wide, in pt-PT. Dialogs and
 * the editor are audited open. Every violation fails the test, listed with its page.
 */

const WIDTHS = [
	{ width: 1440, height: 900 },
	{ width: 390, height: 844 }
];

const callbacks = new CallbackServer(31690);
test.beforeAll(() => callbacks.start());
test.afterAll(() => callbacks.stop());

type Found = AxeFinding;

async function audit(page: Page, label: string, found: Found[]): Promise<void> {
	found.push(...(await axeFindings(page, label)));
}

function report(found: Found[], info: TestInfo): string {
	void info.attach('axe-violations.json', {
		body: JSON.stringify(found, null, 2),
		contentType: 'application/json'
	});
	return describeFindings(found);
}

async function portuguese(browser: Browser, baseURL: string, state?: StorageState) {
	const context = await browser.newContext({ locale: 'pt-PT', storageState: state });
	await context.addCookies([{ name: 'PARAGLIDE_LOCALE', value: 'pt-pt', url: baseURL }]);
	return context;
}

type StorageState = Awaited<ReturnType<BrowserContext['storageState']>>;

/** The people the signed-in pages are audited as, made once for the file. */
interface People {
	/** Notes, folders, history, the recycle bin, a connection, a token, a team, a share. */
	owner: StorageState;
	/** A paid plan (for the cancel page), a folder shared with the owner, one waiting for an answer. */
	friend: StorageState;
	/** Nothing at all: every empty state. */
	fresh: StorageState;
	freshEmail: string;
	ownerId: string;
}

let people: People;

test.beforeAll(async ({ browser, baseURL }) => {
	test.setTimeout(300_000);
	const serverUrl = new URL('/mcp', baseURL);
	const stamp = Date.now();
	const ownerEmail = `e2e-a11y-owner-${stamp}@example.test`;
	const friendEmail = `e2e-a11y-friend-${stamp}@example.test`;
	const freshEmail = `e2e-a11y-fresh-${stamp}@example.test`;

	const ownerContext = await browser.newContext();
	const owner = await ownerContext.newPage();
	owner.on('dialog', (d) => d.accept());
	await signUp(owner, ownerEmail);
	const token = await createTokenInUi(owner, 'Portátil');
	const client = await connectWithToken(serverUrl, token);
	const plan = (step: string) =>
		[
			'---',
			'tags: [projeto, casa]',
			'estado: em curso',
			'---',
			'# Plano',
			'',
			`Abrir em março. Passo: ${step}. Ver [[Ideias]].`,
			'',
			// A blocked image, with the link that opens it in a new tab.
			'![Planta da casa](https://example.test/planta.png)',
			'',
			'```mermaid',
			'graph LR',
			`  A[Ideia] --> B[${step}]`,
			'```',
			''
		].join('\n');
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Projetos/Plano.md', content: plan('Planear') }
	});
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Projetos/Plano.md', content: plan('Lançar'), expected_version: 1 }
	});
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Projetos/Ideias.md', content: '# Ideias\n\n- Esplanada' }
	});
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Casa/Lista.md', content: '# Lista\n\nPão e fruta.' }
	});
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Rascunho.md', content: '# Rascunho\n\nPara apagar.' }
	});
	await client.callTool({ name: 'delete_note', arguments: { path: 'Rascunho.md' } });
	await client.close();

	// A connection made through the consent page.
	const assistant = new BrowserOAuthProvider(callbacks.url, 'Assistente de teste');
	const url = await startAuthorization(serverUrl, assistant);
	const cb = await authorizeInBrowser(owner, callbacks, url, {
		name: 'Claude casa',
		access: 'write',
		folders: 'all'
	});
	await finishAuthorization(serverUrl, assistant, cb);

	// A team on its trial.
	await startTeamTrial(owner, `Equipa ${stamp}`);

	// The friend: a paid plan, and a folder shared with the owner and one shared back.
	const friendContext = await browser.newContext();
	const friend = await friendContext.newPage();
	await signUp(friend, friendEmail);
	await friend.goto('/settings/plan', { waitUntil: 'networkidle' });
	await friend.getByTestId('open-checkout').click();
	await friend.locator('input[name="name"]').fill('Pessoa Teste');
	await friend.getByTestId('checkout-submit').click();
	await expect(friend.getByTestId('billing')).toBeVisible();
	const friendToken = await createTokenInUi(friend, 'Script');
	const friendClient = await connectWithToken(serverUrl, friendToken);
	await friendClient.callTool({
		name: 'write_note',
		arguments: { path: 'Partilha/Notas.md', content: '# Notas\n\nPartilhadas.' }
	});
	await friendClient.close();
	await shareFolder(friend, 'Partilha', ownerEmail);
	// The owner accepts it; the folder shared back stays pending, so the friend's page shows both states.
	await owner.goto('/shared', { waitUntil: 'networkidle' });
	await owner.getByTestId('accept-share').click();
	await expect(owner.getByTestId('shared-card')).toBeVisible();

	await shareFolder(owner, 'Casa', friendEmail, 'read');

	const freshContext = await browser.newContext();
	const fresh = await freshContext.newPage();
	await signUp(fresh, freshEmail);
	// A new account starts with the Demo folder: delete it and empty the recycle bin, so every
	// page of this person is empty again.
	await fresh.goto('/folder/Demo', { waitUntil: 'networkidle' });
	await fresh.getByTestId('folder-delete').click();
	await fresh
		.getByRole('alertdialog', { name: 'Delete this folder?' })
		.getByRole('button', { name: 'Delete folder' })
		.click();
	await expect(fresh).toHaveURL(/\/notes$/);
	await sql(
		`delete from note where deleted_at is not null
		 and owner_id = (select id from "user" where email = $1)`,
		[freshEmail]
	);

	const [{ id: ownerId }] = await sql<{ id: string }>(`select id from "user" where email = $1`, [
		ownerEmail
	]);
	people = {
		owner: await ownerContext.storageState(),
		friend: await friendContext.storageState(),
		fresh: await freshContext.storageState(),
		freshEmail,
		ownerId
	};
	for (const c of [ownerContext, friendContext, freshContext]) await c.close();
});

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
	'/ligar/vscode',
	'/ligar/codex',
	'/ligar/perplexity',
	'/ligar/le-chat',
	'/ligar/gemini-enterprise',
	'/login',
	'/login/review',
	'/account-deleted',
	'/modelos/unknown'
];

for (const size of WIDTHS) {
	test.describe(`at ${size.width} px`, () => {
		test.describe.configure({ timeout: 600_000 });

		test('signed out, every public page passes axe', async ({ browser, baseURL }, info) => {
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

		test('signed in, every page passes axe', async ({ browser, baseURL }, info) => {
			const found: Found[] = [];

			await test.step('the owner: notes, dialogs, editor, settings', async () => {
				const context = await portuguese(browser, baseURL!, people.owner);
				const page = await context.newPage();
				await page.setViewportSize(size);
				for (const path of [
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
				]) {
					await page.goto(path);
					await audit(page, path, found);
				}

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
					const assistant = new BrowserOAuthProvider(callbacks.url, 'Outro assistente');
					const url = await startAuthorization(new URL('/mcp', baseURL), assistant);
					await page.goto(url.href, { waitUntil: 'networkidle' });
					await expect(page).toHaveURL(/\/connect\?/);
					await audit(page, '/connect', found);
				});

				await test.step('the Admin tab, as an admin', async () => {
					await sql(`insert into admin (user_id, source) values ($1, 'admin')`, [people.ownerId]);
					try {
						await page.goto('/settings/admin');
						await audit(page, '/settings/admin', found);
						await page.goto(`/settings/admin?q=e2e&account=${people.ownerId}`);
						await audit(page, '/settings/admin (an account)', found);
					} finally {
						await sql('delete from admin where user_id = $1', [people.ownerId]);
					}
				});
				await context.close();
			});

			await test.step('the friend: a paid plan and its cancellation', async () => {
				const context = await portuguese(browser, baseURL!, people.friend);
				const page = await context.newPage();
				await page.setViewportSize(size);
				for (const path of ['/settings/plan', '/settings/plan/cancel', '/shared']) {
					await page.goto(path);
					await audit(page, path, found);
				}
				await context.close();
			});

			await test.step('someone new: every empty state', async () => {
				const context = await portuguese(browser, baseURL!, people.fresh);
				const page = await context.newPage();
				await page.setViewportSize(size);
				for (const path of [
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
				]) {
					await page.goto(path);
					await audit(page, `${path} (empty)`, found);
				}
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
				await context.close();
			});

			expect(found, report(found, info)).toEqual([]);
		});
	});
}
