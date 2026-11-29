import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ORIGIN } from '$app/env/private';
import { createUser } from '../../../tests/helpers/users';
import { sessionHeaders } from '../../../tests/helpers/auth';
import { auth, PENDING_CONNECTION_OTHER_CLIENT } from './auth';
import { createPendingOAuthConnection } from './connections';
import { db } from './db/index';
import { session } from './db/schema';
import { consentCallClient } from './oauth-flow';

let userId: string;
let headers: Headers;

beforeEach(async () => {
	userId = await createUser('Consent');
	headers = await sessionHeaders(userId);
});

async function setUpFor(clientId: string): Promise<void> {
	const [row] = await db.select().from(session).where(eq(session.userId, userId));
	await createPendingOAuthConnection({
		userId,
		sessionId: row.id,
		clientId,
		name: `Set up for ${clientId}`,
		access: 'read',
		folderIds: 'all'
	});
}

async function refusal(call: Promise<unknown>) {
	return call.then(
		() => null,
		(err: { body?: { code?: string }; statusCode?: number }) => ({
			status: err.statusCode,
			code: err.body?.code
		})
	);
}

const consent = (client: string, accept = true) =>
	auth.api.oauth2Consent({
		headers,
		body: { accept, oauth_query: `client_id=${client}&sig=x` }
	});
const continued = (client: string) =>
	auth.api.oauth2Continue({
		headers,
		body: { postLogin: true, oauth_query: `client_id=${client}&sig=x` }
	});

describe('the connection set up on the connect page is for its own client', () => {
	it('names the client of a call that picks a connection', () => {
		const yes = { accept: true, oauth_query: 'client_id=a&x=1' };
		expect(consentCallClient('/oauth2/consent', yes)).toBe('a');
		const next = { postLogin: true, oauth_query: 'client_id=b' };
		expect(consentCallClient('/oauth2/continue', next)).toBe('b');
		expect(consentCallClient('/oauth2/consent', { accept: true })).toBeNull();
		expect(
			consentCallClient('/oauth2/continue', { postLogin: true, oauth_query: 'x=1' })
		).toBeNull();
		const no = { accept: false, oauth_query: 'client_id=a' };
		expect(consentCallClient('/oauth2/consent', no)).toBeUndefined();
		const selected = { selected: true, oauth_query: 'client_id=a' };
		expect(consentCallClient('/oauth2/continue', selected)).toBeUndefined();
		expect(consentCallClient('/oauth2/authorize', undefined)).toBeUndefined();
	});

	it('never uses a pending connection of client A for a yes to client B', async () => {
		await setUpFor('client-a');
		expect(await refusal(consent('client-b'))).toEqual({
			status: 400,
			code: PENDING_CONNECTION_OTHER_CLIENT
		});
	});

	it('never uses it for a continue of client B, nor for a call that names no client', async () => {
		await setUpFor('client-a');
		expect(await refusal(continued('client-b'))).toEqual({
			status: 400,
			code: PENDING_CONNECTION_OTHER_CLIENT
		});
		const unnamed = auth.api.oauth2Consent({
			headers,
			body: { accept: true, oauth_query: 'sig=x' }
		});
		expect(await refusal(unnamed)).toEqual({ status: 400, code: PENDING_CONNECTION_OTHER_CLIENT });
	});

	it('lets client A through to the route itself, and a no to client B', async () => {
		await setUpFor('client-a');
		const calls = [
			() => consent('client-a'),
			() => continued('client-a'),
			() => consent('client-b', false)
		];
		for (const call of calls) {
			const answer = await refusal(call());
			// The route itself answers (here: a bad signature), not the client check.
			expect(answer).not.toBeNull();
			expect(answer?.code).not.toBe(PENDING_CONNECTION_OTHER_CLIENT);
		}
	});

	it('leaves a call alone when nothing is being set up', async () => {
		const answer = await refusal(consent('client-b'));
		expect(answer).not.toBeNull();
		expect(answer?.code).not.toBe(PENDING_CONNECTION_OTHER_CLIENT);
	});
});

describe('the consent routes over HTTP', () => {
	it('closes the route that edits a consent, even with a session', async () => {
		const response = await auth.handler(
			new Request(`${ORIGIN}/api/auth/oauth2/update-consent`, {
				method: 'POST',
				headers: { ...Object.fromEntries(headers), 'content-type': 'application/json' },
				body: JSON.stringify({ id: 'x', update: { scopes: ['openid'] } })
			})
		);
		expect(response.status).toBe(404);
	});
});
