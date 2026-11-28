import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORIGIN } from '$app/env/private';
import { createUser } from '../../../../tests/helpers/users';
import { sessionHeaders } from '../../../../tests/helpers/auth';
import { auth, mcpResource } from '../auth';
import { db } from '../db/index';
import { connection, oauthClient } from '../db/schema';
import {
	createManualClient,
	deleteManualClient,
	listManualClients,
	ManualClientError,
	rotateManualClientSecret
} from './manual';
import { clientPrivileges, MANUAL_CLIENTS_MAX } from './policy';

const ENTERPRISE = 'https://vertexaisearch.cloud.google.com/oauth-redirect';

let owner: string;
let ownerHeaders: Headers;
let stranger: string;
let strangerHeaders: Headers;

beforeEach(async () => {
	owner = await createUser('Owner');
	ownerHeaders = await sessionHeaders(owner);
	stranger = await createUser('Stranger');
	strangerHeaders = await sessionHeaders(stranger);
});

function create(userId = owner, headers = ownerHeaders, redirectUris = [ENTERPRISE]) {
	return createManualClient(headers, {
		userId,
		name: 'Company Gemini',
		redirectUris,
		authMethod: 'client_secret_basic'
	});
}

async function storedClient(clientId: string) {
	const [row] = await db.select().from(oauthClient).where(eq(oauthClient.clientId, clientId));
	return row;
}

async function oauthConnection(userId: string, clientId: string): Promise<string> {
	const [row] = await db
		.insert(connection)
		.values({
			userId,
			name: 'Through the client',
			kind: 'oauth',
			access: 'read',
			allFolders: true,
			status: 'active',
			clientId
		})
		.returning({ id: connection.id });
	return row.id;
}

describe('manual OAuth clients', () => {
	it('creates a confidential client whose secret is shown once and stored only hashed', async () => {
		const sheet = await create();
		expect(sheet.clientSecret.length).toBeGreaterThanOrEqual(32);
		expect(sheet).toMatchObject({
			authorizationUrl: `${ORIGIN}/api/auth/oauth2/authorize`,
			tokenUrl: `${ORIGIN}/api/auth/oauth2/token`,
			scopes: 'openid profile email offline_access',
			resource: mcpResource,
			authMethod: 'client_secret_basic'
		});

		const row = await storedClient(sheet.clientId);
		expect(row.userId).toBe(owner);
		expect(row.clientSecret).toBeTruthy();
		expect(row.clientSecret).not.toContain(sheet.clientSecret);
		expect(row.tokenEndpointAuthMethod).toBe('client_secret_basic');
		expect(row.grantTypes).toEqual(['authorization_code', 'refresh_token']);
		expect(row.requirePKCE ?? true).toBe(true);

		const listed = await listManualClients(ownerHeaders);
		expect(listed.map((c) => c.clientId)).toEqual([sheet.clientId]);
		expect(listed[0]).toMatchObject({ name: 'Company Gemini', redirectUris: [ENTERPRISE] });
		expect(JSON.stringify(listed)).not.toContain(sheet.clientSecret);
	});

	it('keeps the authentication method chosen, and refuses redirect addresses Better Auth refuses', async () => {
		const post = await createManualClient(ownerHeaders, {
			userId: owner,
			name: 'Post',
			redirectUris: [ENTERPRISE],
			authMethod: 'client_secret_post'
		});
		expect((await storedClient(post.clientId)).tokenEndpointAuthMethod).toBe('client_secret_post');
		await expect(create(owner, ownerHeaders, ['http://example.test/callback'])).rejects.toEqual(
			new ManualClientError('redirect_uri')
		);
	});

	it('accepts a loopback redirect for an app on the device', async () => {
		const sheet = await create(owner, ownerHeaders, ['http://127.0.0.1:31689/callback']);
		expect((await storedClient(sheet.clientId)).applicationType).toBe('native');
	});

	it('rotates the owner’s secret: a new one, and the old hash replaced', async () => {
		const sheet = await create();
		const before = (await storedClient(sheet.clientId)).clientSecret;
		const rotated = await rotateManualClientSecret(ownerHeaders, sheet.clientId);
		expect(rotated.clientId).toBe(sheet.clientId);
		expect(rotated.clientSecret).not.toBe(sheet.clientSecret);
		expect((await storedClient(sheet.clientId)).clientSecret).not.toBe(before);
	});

	it('never lets one person see, rotate or delete another person’s client', async () => {
		const sheet = await create();
		const before = (await storedClient(sheet.clientId)).clientSecret;
		await oauthConnection(owner, sheet.clientId);

		expect(await listManualClients(strangerHeaders)).toEqual([]);
		await expect(rotateManualClientSecret(strangerHeaders, sheet.clientId)).rejects.toEqual(
			new ManualClientError('not_found')
		);
		await expect(deleteManualClient(strangerHeaders, sheet.clientId)).rejects.toEqual(
			new ManualClientError('not_found')
		);
		await expect(
			auth.api.getOAuthClient({ headers: strangerHeaders, query: { client_id: sheet.clientId } })
		).rejects.toThrow();

		const row = await storedClient(sheet.clientId);
		expect(row.clientSecret).toBe(before);
		const [conn] = await db
			.select()
			.from(connection)
			.where(eq(connection.clientId, sheet.clientId));
		expect(conn.status).toBe('active');
	});

	it('answers "not found" for a client that does not exist', async () => {
		await expect(rotateManualClientSecret(ownerHeaders, randomUUID())).rejects.toEqual(
			new ManualClientError('not_found')
		);
		await expect(deleteManualClient(ownerHeaders, randomUUID())).rejects.toEqual(
			new ManualClientError('not_found')
		);
	});

	it('deletes the client and revokes every connection made through it, whoever made it', async () => {
		const sheet = await create();
		const mine = await oauthConnection(owner, sheet.clientId);
		const colleague = await oauthConnection(stranger, sheet.clientId);
		const other = await oauthConnection(stranger, 'some-other-client');

		expect(await deleteManualClient(ownerHeaders, sheet.clientId)).toBe(2);
		expect(await storedClient(sheet.clientId)).toBeUndefined();
		const statuses = await db.select().from(connection).where(eq(connection.userId, stranger));
		expect(statuses.find((c) => c.id === colleague)?.status).toBe('revoked');
		expect(statuses.find((c) => c.id === other)?.status).toBe('active');
		const [own] = await db.select().from(connection).where(eq(connection.id, mine));
		expect(own.status).toBe('revoked');
	});

	it('revokes again after the delete, for a connection made while the client was going', async () => {
		const sheet = await create();
		const original = auth.api.deleteOAuthClient;
		let late = '';
		const spy = vi
			.spyOn(auth.api, 'deleteOAuthClient')
			.mockImplementationOnce(async (...args: Parameters<typeof original>) => {
				late = await oauthConnection(stranger, sheet.clientId);
				return original(...args);
			});
		try {
			expect(await deleteManualClient(ownerHeaders, sheet.clientId)).toBe(1);
		} finally {
			spy.mockRestore();
		}
		const [row] = await db.select().from(connection).where(eq(connection.id, late));
		expect(row.status).toBe('revoked');
	});

	it('reports a refusal that is not a redirect problem as a plain failure', async () => {
		await expect(
			createManualClient(ownerHeaders, {
				userId: owner,
				name: 'Odd',
				redirectUris: [ENTERPRISE],
				authMethod: 'private_key_jwt' as never
			})
		).rejects.toEqual(new ManualClientError('failed'));
	});

	it('lists only clients with a secret, and never turns a rotate or delete refusal into a crash', async () => {
		const publicId = `public-${owner}`;
		await db.insert(oauthClient).values({
			id: randomUUID(),
			clientId: publicId,
			userId: owner,
			name: 'Registered before',
			redirectUris: [ENTERPRISE],
			tokenEndpointAuthMethod: 'none'
		});
		const sheet = await create();
		expect((await listManualClients(ownerHeaders)).map((c) => c.clientId)).toEqual([
			sheet.clientId
		]);

		await expect(rotateManualClientSecret(ownerHeaders, publicId)).rejects.toEqual(
			new ManualClientError('failed')
		);
		await expect(deleteManualClient(ownerHeaders, publicId)).resolves.toBeTypeOf('number');
	});

	it('caps the clients of one person', async () => {
		await db.insert(oauthClient).values(
			Array.from({ length: MANUAL_CLIENTS_MAX }, (_, i) => ({
				id: randomUUID(),
				clientId: `cap-${owner}-${i}`,
				userId: owner,
				redirectUris: [ENTERPRISE]
			}))
		);
		await expect(create()).rejects.toEqual(new ManualClientError('limit'));
		expect(await clientPrivileges({ action: 'create', user: { id: owner } })).toBe(false);
		expect(await clientPrivileges({ action: 'create', user: { id: stranger } })).toBe(true);
	});
});

describe('client privileges', () => {
	it('lets a person read, list, rotate and delete, and nobody change a client or its grants', async () => {
		const user = { id: owner };
		for (const action of ['read', 'list', 'rotate', 'delete'] as const) {
			expect(await clientPrivileges({ action, user })).toBe(true);
		}
		for (const action of ['update', 'configure-client-credentials-scopes'] as const) {
			expect(await clientPrivileges({ action, user })).toBe(false);
		}
		expect(await clientPrivileges({ action: 'create' })).toBe(false);
		expect(await clientPrivileges({ action: 'create', user: { id: 'team_x' } })).toBe(false);
	});

	it('closes Better Auth’s client routes over HTTP, even with a session', async () => {
		for (const path of [
			'create-client',
			'get-clients',
			'get-client?client_id=x',
			'update-client',
			'client/rotate-secret',
			'delete-client'
		]) {
			const get = path.startsWith('get-');
			const response = await auth.handler(
				new Request(`${ORIGIN}/api/auth/oauth2/${path}`, {
					method: get ? 'GET' : 'POST',
					headers: { ...Object.fromEntries(ownerHeaders), 'content-type': 'application/json' },
					body: get ? undefined : JSON.stringify({ client_id: 'x', redirect_uris: [ENTERPRISE] })
				})
			);
			expect(response.status, path).toBe(404);
		}
	});
});
