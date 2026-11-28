import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ORIGIN } from '$app/env/private';
import { createUser } from '../../../../tests/helpers/users';
import { sessionHeaders } from '../../../../tests/helpers/auth';
import { auth } from '../auth';
import { db } from '../db/index';
import { oauthClient } from '../db/schema';
import { anonymousRegistration, REGISTRATION_PATH } from './registration';

const COOKIE = 'better-auth.session_token=signed-value';

function post(path: string, headers: Record<string, string> = {}): Request {
	return new Request(new URL(path, ORIGIN), {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers },
		body: JSON.stringify({
			client_name: 'Registered by an assistant',
			redirect_uris: ['https://assistant.example.test/callback'],
			token_endpoint_auth_method: 'none'
		})
	});
}

describe('anonymous dynamic registration', () => {
	it('drops the session cookie of a registration request and keeps the rest', async () => {
		const request = post(REGISTRATION_PATH, { cookie: COOKIE, 'x-custom': 'kept' });
		const anonymous = anonymousRegistration(request, REGISTRATION_PATH);
		expect(anonymous.headers.get('cookie')).toBeNull();
		expect(anonymous.headers.get('x-custom')).toBe('kept');
		expect(anonymous.method).toBe('POST');
		expect(await anonymous.json()).toMatchObject({ client_name: 'Registered by an assistant' });
	});

	it('leaves every other request as it is, cookie included', () => {
		for (const path of ['/api/auth/oauth2/token', '/api/auth/oauth2/authorize', '/settings']) {
			const request = post(path, { cookie: COOKIE });
			const same = anonymousRegistration(request, path);
			expect(same).toBe(request);
			expect(same.headers.get('cookie')).toBe(COOKIE);
		}
	});

	it('creates a client with no owner even when the request came with a session', async () => {
		const owner = await createUser('Registrant');
		const cookie = (await sessionHeaders(owner)).get('cookie')!;

		const response = await auth.handler(
			anonymousRegistration(post(REGISTRATION_PATH, { cookie }), REGISTRATION_PATH)
		);
		expect(response.status).toBe(201);
		const { client_id } = (await response.json()) as { client_id: string };
		const [row] = await db.select().from(oauthClient).where(eq(oauthClient.clientId, client_id));
		expect(row.userId).toBeNull();
	});

	it('would have made the client the person’s own without the helper', async () => {
		const owner = await createUser('Registrant');
		const cookie = (await sessionHeaders(owner)).get('cookie')!;

		const response = await auth.handler(post(REGISTRATION_PATH, { cookie }));
		expect(response.status).toBe(201);
		const { client_id } = (await response.json()) as { client_id: string };
		const [row] = await db.select().from(oauthClient).where(eq(oauthClient.clientId, client_id));
		expect(row.userId).toBe(owner);
	});
});
