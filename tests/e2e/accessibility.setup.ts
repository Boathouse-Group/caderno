import { expect, test } from './helpers/test';
import {
	ACCESSIBILITY_CALLBACK_PORT,
	forgetPeople,
	savePeople
} from './helpers/accessibility-people';
import { CallbackServer } from './helpers/callback-server';
import { sql } from './helpers/database';
import {
	authorizeInBrowser,
	createTokenInUi,
	deleteDemoFolder,
	shareFolder,
	signIn,
	startTeamTrial
} from './helpers/flows';
import {
	BrowserOAuthProvider,
	connectWithToken,
	finishAuthorization,
	startAuthorization
} from './helpers/mcp-client';

/**
 * Makes the people of the signed-in accessibility audit once, for every test of
 * `accessibility-signed-in.e2e.ts`, which runs after it (the `accessibility` project depends on
 * this one), and saves their sessions.
 */

const callbacks = new CallbackServer(ACCESSIBILITY_CALLBACK_PORT);
test.beforeAll(() => callbacks.start());
test.afterAll(() => callbacks.stop());

test('the people of the accessibility audit', async ({ browser, baseURL }) => {
	test.setTimeout(300_000);
	forgetPeople();
	const serverUrl = new URL('/mcp', baseURL);
	const stamp = Date.now();
	const ownerEmail = `e2e-a11y-owner-${stamp}@example.test`;
	const friendEmail = `e2e-a11y-friend-${stamp}@example.test`;
	const freshEmail = `e2e-a11y-fresh-${stamp}@example.test`;
	const adminEmail = `e2e-a11y-admin-${stamp}@example.test`;

	const ownerContext = await browser.newContext();
	const owner = await ownerContext.newPage();
	owner.on('dialog', (d) => d.accept());
	await signIn(owner, ownerEmail);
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
	await signIn(friend, friendEmail);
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

	// A new account starts with the Demo folder: delete it and empty the recycle bin, so every
	// page of this person is empty again.
	const freshContext = await browser.newContext();
	const fresh = await freshContext.newPage();
	await signIn(fresh, freshEmail);
	await deleteDemoFolder(fresh);
	await sql(
		`delete from note where deleted_at is not null
		 and owner_id = (select id from "user" where email = $1)`,
		[freshEmail]
	);

	const adminContext = await browser.newContext();
	await signIn(await adminContext.newPage(), adminEmail);

	const idOf = async (email: string) =>
		(await sql<{ id: string }>(`select id from "user" where email = $1`, [email]))[0].id;
	savePeople({
		owner: await ownerContext.storageState(),
		friend: await friendContext.storageState(),
		fresh: await freshContext.storageState(),
		admin: await adminContext.storageState(),
		freshEmail,
		ownerId: await idOf(ownerEmail),
		adminId: await idOf(adminEmail)
	});
	for (const c of [ownerContext, friendContext, freshContext, adminContext]) await c.close();
});
