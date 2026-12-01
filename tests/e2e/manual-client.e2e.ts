import { createHash, randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from './helpers/test';
import { axeFindings, describeFindings } from './helpers/axe';
import { CallbackServer } from './helpers/callback-server';
import { authorizeInBrowser, signIn } from './helpers/flows';
import { connectWithToken, textOf } from './helpers/mcp-client';

/**
 * A manual OAuth client, the way Gemini Enterprise uses one: the person creates it in the
 * settings and copies its secret once; the assistant runs the authorization code flow with
 * PKCE and HTTP Basic, without a `resource` parameter; the person passes the connect page;
 * the token works at /mcp. Rotating replaces the secret, deleting revokes the connection.
 * Secrets and tokens are only ever compared, never printed.
 */

const callbacks = new CallbackServer(31689);

test.beforeAll(() => callbacks.start());
test.afterAll(() => callbacks.stop());

interface Sheet {
	clientId: string;
	clientSecret: string;
	authorizationUrl: string;
	tokenUrl: string;
	scopes: string;
	resource: string;
}

async function readSheet(page: Page): Promise<Sheet> {
	const sheet = page.getByTestId('client-sheet');
	await expect(sheet).toBeVisible();
	await expect(sheet).toContainText('Copy the secret now');
	const field = (name: string) => sheet.getByRole('textbox', { name, exact: true }).inputValue();
	return {
		clientId: await field('Client ID'),
		clientSecret: await field('Client secret'),
		authorizationUrl: await field('Authorization URL'),
		tokenUrl: await field('Token URL'),
		scopes: await field('Scopes'),
		resource: await field('Resource (resource)')
	};
}

function basic(id: string, secret: string): string {
	return `Basic ${Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString('base64')}`;
}

async function tokenRequest(
	sheet: Sheet,
	params: Record<string, string>,
	auth: { basic?: string; body?: { id: string; secret: string } }
): Promise<{ status: number; body: TokenBody }> {
	const form = new URLSearchParams(params);
	if (auth.body) {
		form.set('client_id', auth.body.id);
		form.set('client_secret', auth.body.secret);
	}
	const response = await fetch(sheet.tokenUrl, {
		method: 'POST',
		headers: {
			'content-type': 'application/x-www-form-urlencoded',
			...(auth.basic ? { authorization: auth.basic } : {})
		},
		body: form
	});
	return { status: response.status, body: (await response.json()) as TokenBody };
}

interface TokenBody {
	access_token?: string;
	refresh_token?: string;
	error?: string;
}

function audience(accessToken: string): unknown {
	const payload = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString()) as {
		aud?: unknown;
	};
	return payload.aud;
}

test('without JavaScript the secret of a new client and of a new secret is still shown', async ({
	page,
	browser,
	baseURL
}) => {
	await signIn(page, `e2e-manual-client-plain-${Date.now()}@example.test`);
	const plain = await browser.newContext({
		baseURL,
		storageState: await page.context().storageState(),
		javaScriptEnabled: false
	});
	try {
		const plainPage = await plain.newPage();
		await plainPage.goto('/settings/connections');
		const form = plainPage.locator('form[action="?/createClient"]');
		await form.locator('input[name="name"]').fill('Plain client');
		await form
			.locator('textarea[name="redirectUris"]')
			.fill('https://vertexaisearch.cloud.google.com/oauth-redirect');
		await form.locator('button[type="submit"]').click();

		const created = await readSheet(plainPage);
		expect(created.clientSecret.length).toBeGreaterThanOrEqual(32);

		const card = plainPage.getByTestId('client-card').filter({ hasText: 'Plain client' });
		await expect(card.getByRole('button', { name: 'New secret Plain client' })).toBeVisible();
		await expect(card.getByRole('button', { name: 'Delete Plain client' })).toBeVisible();
		await card.getByRole('button', { name: 'New secret Plain client' }).click();

		const rotated = await readSheet(plainPage);
		expect(rotated.clientId).toBe(created.clientId);
		expect(rotated.clientSecret === created.clientSecret, 'the secret changed').toBe(false);
		await expect(plainPage.getByTestId('client-sheet')).toContainText(
			'New secret for "Plain client"'
		);

		await plainPage
			.getByTestId('client-card')
			.filter({ hasText: 'Plain client' })
			.getByRole('button', { name: 'Delete Plain client' })
			.click();
		await expect(plainPage.getByText('Client "Plain client" deleted')).toBeVisible();
	} finally {
		await plain.close();
	}
});

test('a manual OAuth client: create, authorize with PKCE and HTTP Basic, rotate, delete', async ({
	page,
	baseURL
}) => {
	const serverUrl = new URL('/mcp', baseURL);
	await signIn(page, `e2e-manual-client-${Date.now()}@example.test`);

	let sheet!: Sheet;
	await test.step('create a client in the settings and see its secret once', async () => {
		await page.goto('/settings/connections', { waitUntil: 'networkidle' });
		const form = page.locator('form[action="?/createClient"]');
		await form.locator('input[name="name"]').fill('E2E enterprise');
		await form.locator('textarea[name="redirectUris"]').fill(callbacks.url);
		await page.getByTestId('redirect-preset-gemini-enterprise').click();
		await expect(form.locator('textarea[name="redirectUris"]')).toHaveValue(
			`${callbacks.url}\nhttps://vertexaisearch.cloud.google.com/oauth-redirect`
		);
		await form.locator('summary').click();
		await expect(
			form.locator('input[name="authMethod"][value="client_secret_basic"]')
		).toBeChecked();
		await form.locator('button[type="submit"]').click();

		sheet = await readSheet(page);
		expect(sheet.clientSecret.length).toBeGreaterThanOrEqual(32);
		expect(sheet.authorizationUrl).toBe(new URL('/api/auth/oauth2/authorize', baseURL).href);
		expect(sheet.resource).toBe(serverUrl.href);
		await expect(
			page.getByTestId('client-card').filter({ hasText: 'E2E enterprise' })
		).toBeVisible();
		const findings = await axeFindings(page, '/settings/connections (client created)');
		expect(findings, describeFindings(findings)).toEqual([]);

		await page.reload({ waitUntil: 'networkidle' });
		await expect(page.getByTestId('client-sheet')).toHaveCount(0);
		expect((await page.content()).includes(sheet.clientSecret), 'secret shown again').toBe(false);
	});

	let refreshToken = '';
	let accessToken = '';
	await test.step('authorize with PKCE, pass the connect page, exchange the code with HTTP Basic', async () => {
		const verifier = randomBytes(32).toString('base64url');
		const challenge = createHash('sha256').update(verifier).digest('base64url');
		const state = randomBytes(8).toString('hex');
		// No `resource`: the server takes it to mean the MCP endpoint.
		const url = new URL(sheet.authorizationUrl);
		url.search = new URLSearchParams({
			response_type: 'code',
			client_id: sheet.clientId,
			redirect_uri: callbacks.url,
			scope: sheet.scopes,
			state,
			code_challenge: challenge,
			code_challenge_method: 'S256'
		}).toString();
		const callback = await authorizeInBrowser(page, callbacks, url, {
			name: 'E2E enterprise connection',
			access: 'read',
			folders: 'all'
		});
		expect(callback.searchParams.get('state')).toBe(state);
		const code = callback.searchParams.get('code');
		expect(code).toBeTruthy();

		const exchanged = await tokenRequest(
			sheet,
			{
				grant_type: 'authorization_code',
				code: code!,
				redirect_uri: callbacks.url,
				code_verifier: verifier
			},
			{ basic: basic(sheet.clientId, sheet.clientSecret) }
		);
		expect(exchanged.status).toBe(200);
		accessToken = exchanged.body.access_token ?? '';
		refreshToken = exchanged.body.refresh_token ?? '';
		expect(accessToken.split('.')).toHaveLength(3);
		expect(refreshToken.length).toBeGreaterThan(0);
		expect([audience(accessToken)].flat()).toContain(serverUrl.href);
	});

	await test.step('the token reaches /mcp with the scope chosen on the connect page', async () => {
		const client = await connectWithToken(serverUrl, accessToken);
		const tools = (await client.listTools()).tools.map((t) => t.name);
		expect(tools).toContain('list_folders');
		expect(tools).not.toContain('write_note');
		expect(textOf(await client.callTool({ name: 'list_folders', arguments: {} }))).toBeTruthy();
		await client.close();
	});

	await test.step('the client accepts only its own authentication method', async () => {
		const posted = await tokenRequest(
			sheet,
			{ grant_type: 'refresh_token', refresh_token: refreshToken },
			{ body: { id: sheet.clientId, secret: sheet.clientSecret } }
		);
		expect([400, 401]).toContain(posted.status);
		expect(posted.body.error).toBe('invalid_client');
	});

	await test.step('rotate the secret: the old one stops, the new one refreshes', async () => {
		await page.goto('/settings/connections', { waitUntil: 'networkidle' });
		await page
			.getByTestId('client-card')
			.filter({ hasText: 'E2E enterprise' })
			.locator('form[action="?/rotateClient"] button')
			.click();
		await page.getByRole('alertdialog').getByRole('button', { name: 'New secret' }).click();
		const rotated = await readSheet(page);
		expect(rotated.clientId).toBe(sheet.clientId);
		expect(rotated.clientSecret === sheet.clientSecret, 'the secret changed').toBe(false);

		const old = await tokenRequest(
			sheet,
			{ grant_type: 'refresh_token', refresh_token: refreshToken },
			{ basic: basic(sheet.clientId, sheet.clientSecret) }
		);
		expect(old.status).toBe(401);
		const fresh = await tokenRequest(
			sheet,
			{ grant_type: 'refresh_token', refresh_token: refreshToken },
			{ basic: basic(rotated.clientId, rotated.clientSecret) }
		);
		expect(fresh.status).toBe(200);
		accessToken = fresh.body.access_token ?? '';
		expect([audience(accessToken)].flat()).toContain(serverUrl.href);
		const client = await connectWithToken(serverUrl, accessToken);
		expect((await client.listTools()).tools.length).toBeGreaterThan(0);
		await client.close();
	});

	await test.step('delete the client: its connection is revoked and its token refused', async () => {
		await page
			.getByTestId('client-card')
			.filter({ hasText: 'E2E enterprise' })
			.locator('form[action="?/deleteClient"] button')
			.click();
		await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
		// The notice and its live-region copy carry the same text.
		await expect(page.getByText('Client "E2E enterprise" deleted').first()).toBeVisible();
		await expect(page.getByTestId('client-card')).toHaveCount(0);
		await expect(connectWithToken(serverUrl, accessToken)).rejects.toThrow();

		await page.reload({ waitUntil: 'networkidle' });
		await page.locator('details summary', { hasText: 'revoked' }).click();
		await expect(
			page.getByTestId('connection-card').filter({ hasText: 'E2E enterprise connection' })
		).toContainText('Revoked');
	});
});
