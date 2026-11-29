import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { sessionHeaders } from '../../../../tests/helpers/auth';
import { db } from '#lib/server/db/index.ts';
import { connection, oauthClient } from '#lib/server/db/schema.ts';
import { actions } from './+page.server';

// Better Auth sets its cookies on the request event.
vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
	})
}));

let userId: string;
let headers: Headers;

beforeEach(async () => {
	userId = await createUser('Creator');
	headers = await sessionHeaders(userId);
});

/** Creating a token or a client posts the form as the page does, with the session's age set. */
async function post(
	action: 'createToken' | 'createClient' | 'rotateClient',
	fields: URLSearchParams,
	ageMinutes: number
) {
	const request = new Request('http://localhost/settings/connections', {
		method: 'POST',
		headers: new Headers({
			...Object.fromEntries(headers),
			'content-type': 'application/x-www-form-urlencoded'
		}),
		body: fields
	});
	const locals = {
		user: { id: userId },
		session: { createdAt: new Date(Date.now() - ageMinutes * 60_000) },
		clientIp: '203.0.113.9'
	};
	const event = { request, locals, url: new URL(request.url) };
	return (await actions[action](event as never)) as {
		status?: number;
		data?: { form: { message?: { kind: string } } };
		form?: { message?: { kind: string } };
	};
}

const tokenFields = () => new URLSearchParams({ name: 'Laptop', access: 'read', folders: 'all' });
const clientFields = () =>
	new URLSearchParams({
		name: 'Company Gemini',
		redirectUris: 'https://vertexaisearch.cloud.google.com/oauth-redirect',
		authMethod: 'client_secret_basic'
	});

const tokens = () =>
	db
		.select({ id: connection.id })
		.from(connection)
		.where(and(eq(connection.userId, userId), eq(connection.kind, 'api_token')))
		.then((rows) => rows.length);
const clients = () =>
	db
		.select({ id: oauthClient.clientId })
		.from(oauthClient)
		.where(eq(oauthClient.userId, userId))
		.then((rows) => rows.length);

describe('new access needs a recent sign-in', () => {
	it('refuses a new API token after an old sign-in and makes none', async () => {
		const answer = await post('createToken', tokenFields(), 60);
		expect(answer.status).toBe(403);
		expect(answer.data?.form.message?.kind).toBe('reauth');
		expect(await tokens()).toBe(0);
	});

	it('makes the token after a recent sign-in', async () => {
		const answer = await post('createToken', tokenFields(), 2);
		expect(answer.form?.message?.kind).toBe('created');
		expect(await tokens()).toBe(1);
	});

	it('refuses a new manual client after an old sign-in and makes none', async () => {
		const answer = await post('createClient', clientFields(), 60);
		expect(answer.status).toBe(403);
		expect(answer.data?.form.message?.kind).toBe('reauth');
		expect(await clients()).toBe(0);
	});

	it('makes the client after a recent sign-in', async () => {
		const answer = await post('createClient', clientFields(), 2);
		expect(answer.form?.message?.kind).toBe('sheet');
		expect(await clients()).toBe(1);
	});

	it('refuses a new secret after an old sign-in and keeps the old one; gives one after a recent sign-in', async () => {
		await post('createClient', clientFields(), 2);
		const [client] = await db
			.select({ id: oauthClient.clientId, secret: oauthClient.clientSecret })
			.from(oauthClient)
			.where(eq(oauthClient.userId, userId));
		const fields = () => new URLSearchParams({ clientId: client.id });

		const refused = (await post('rotateClient', fields(), 60)) as {
			status?: number;
			data?: { clientAction?: { kind: string }; reauth?: boolean };
		};
		expect(refused.status).toBe(403);
		expect(refused.data).toMatchObject({ clientAction: { kind: 'reauth' }, reauth: true });
		const [kept] = await db
			.select({ secret: oauthClient.clientSecret })
			.from(oauthClient)
			.where(eq(oauthClient.clientId, client.id));
		expect(kept.secret).toBe(client.secret);

		const rotated = (await post('rotateClient', fields(), 2)) as {
			clientAction?: { kind: string; rotated?: boolean };
		};
		expect(rotated.clientAction).toMatchObject({ kind: 'sheet', rotated: true });
		const [changed] = await db
			.select({ secret: oauthClient.clientSecret })
			.from(oauthClient)
			.where(eq(oauthClient.clientId, client.id));
		expect(changed.secret === client.secret).toBe(false);
	});
});
