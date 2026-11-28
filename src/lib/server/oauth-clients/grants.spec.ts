import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ORIGIN } from '$app/env/private';
import { createUser } from '../../../../tests/helpers/users';
import { sessionHeaders } from '../../../../tests/helpers/auth';
import { auth } from '../auth';
import { db } from '../db/index';
import { oauthClient } from '../db/schema';
import { REGISTRATION_PATH } from './registration';

/**
 * The authorization server issues tokens only for a person: the authorization code and the
 * refresh token. The `client_credentials` grant is neither advertised, accepted nor
 * registrable.
 */

const GRANTS = ['authorization_code', 'refresh_token'];

function get(path: string): Request {
	return new Request(new URL(path, ORIGIN));
}

function register(body: object, headers: Record<string, string> = {}): Request {
	return new Request(new URL(REGISTRATION_PATH, ORIGIN), {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers },
		body: JSON.stringify({
			client_name: 'Grant check',
			redirect_uris: ['https://assistant.example.test/callback'],
			...body
		})
	});
}

describe('grant types', () => {
	it('discovery lists the authorization code and refresh token grants only', async () => {
		for (const path of [
			'/.well-known/oauth-authorization-server/api/auth',
			'/api/auth/.well-known/openid-configuration'
		]) {
			const response = await auth.handler(get(path));
			expect(response.status).toBe(200);
			const metadata = (await response.json()) as { grant_types_supported: string[] };
			expect(metadata.grant_types_supported, path).toEqual(GRANTS);
		}
	});

	it('refuses a token request with the client_credentials grant', async () => {
		const response = await auth.handler(
			new Request(new URL('/api/auth/oauth2/token', ORIGIN), {
				method: 'POST',
				headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN },
				body: new URLSearchParams({
					grant_type: 'client_credentials',
					client_id: 'any-client',
					client_secret: 'any-secret'
				}).toString()
			})
		);
		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({ error: 'unsupported_grant_type' });
	});

	it('drops client_credentials from a registration that also asks for a person’s grants', async () => {
		const response = await auth.handler(
			register({
				token_endpoint_auth_method: 'none',
				grant_types: ['authorization_code', 'refresh_token', 'client_credentials']
			})
		);
		expect(response.status).toBe(201);
		const { client_id, grant_types } = (await response.json()) as {
			client_id: string;
			grant_types: string[];
		};
		expect(grant_types).toEqual(GRANTS);
		const [row] = await db.select().from(oauthClient).where(eq(oauthClient.clientId, client_id));
		expect(row.grantTypes).toEqual(GRANTS);
	});

	it('refuses a registration for client_credentials alone, even with a session', async () => {
		const owner = await createUser('Grant check');
		const cookie = (await sessionHeaders(owner)).get('cookie')!;
		const response = await auth.handler(
			register(
				{
					token_endpoint_auth_method: 'client_secret_basic',
					grant_types: ['client_credentials'],
					redirect_uris: undefined
				},
				{ cookie }
			)
		);
		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({ error: 'invalid_client_metadata' });
	});
});
