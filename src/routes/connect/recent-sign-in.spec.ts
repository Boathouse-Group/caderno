import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../tests/helpers/users';
import { sessionHeaders } from '../../../tests/helpers/auth';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { connection, session } from '#lib/server/db/schema.ts';
import { RECENT_SIGN_IN_REQUIRED } from '#lib/recent-sign-in.ts';
import { actions } from './+page.server';

// Better Auth sets its cookies on the request event.
vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
	})
}));

// The signed authorization request: its signature is Better Auth's and is not what this proves.
vi.mock('#lib/server/oauth-flow.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/oauth-flow.ts')>()),
	signedOAuthQuery: () =>
		Promise.resolve(
			new URLSearchParams({ client_id: 'some-client', redirect_uri: 'https://example.test/cb' })
		)
}));

let userId: string;
let headers: Headers;

beforeEach(async () => {
	userId = await createUser('Consenting');
	headers = await sessionHeaders(userId);
});

async function ageSessions(): Promise<void> {
	await db
		.update(session)
		.set({ createdAt: new Date(Date.now() - 60 * 60_000) })
		.where(eq(session.userId, userId));
}

/** "Allow" posted as the page does, with the session's age set. */
async function allow(ageMinutes: number) {
	const request = new Request('http://localhost/connect?client_id=some-client&/allow', {
		method: 'POST',
		headers: new Headers({
			...Object.fromEntries(headers),
			'content-type': 'application/x-www-form-urlencoded'
		}),
		body: new URLSearchParams({ name: 'Claude', access: 'read', folders: 'all' })
	});
	const locals = {
		user: { id: userId },
		session: { id: 'session-id', createdAt: new Date(Date.now() - ageMinutes * 60_000) },
		clientIp: '203.0.113.9'
	};
	return (await actions.allow({ request, locals, url: new URL(request.url) } as never)) as {
		status?: number;
		data?: { form: { message?: { kind: string } } };
	};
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

describe('allowing an assistant needs a recent sign-in', () => {
	it('refuses "Allow" after an old sign-in and makes no connection', async () => {
		const answer = await allow(60);
		expect(answer.status).toBe(403);
		expect(answer.data?.form.message?.kind).toBe('reauth');
		expect(await db.select().from(connection).where(eq(connection.userId, userId))).toHaveLength(0);
	});

	it('lets "Allow" through after a recent sign-in: the connection is set up', async () => {
		// The authorization itself fails here (no real request was signed), after the check.
		await expect(allow(2)).rejects.toMatchObject({ status: 400 });
		const rows = await db.select().from(connection).where(eq(connection.userId, userId));
		expect(rows.map((r) => r.status)).toEqual(['pending']);
	});

	it('refuses a yes at Better Auth’s consent route for an old session, never a no', async () => {
		await ageSessions();
		const body = { oauth_query: 'client_id=some-client&sig=x' };
		expect(
			await refusal(auth.api.oauth2Consent({ headers, body: { ...body, accept: true } }))
		).toEqual({ status: 403, code: RECENT_SIGN_IN_REQUIRED });
		const no = await refusal(auth.api.oauth2Consent({ headers, body: { ...body, accept: false } }));
		expect(no).not.toMatchObject({ code: RECENT_SIGN_IN_REQUIRED });
	});

	it('lets a yes reach the consent route for a recent session', async () => {
		const answer = await refusal(
			auth.api.oauth2Consent({
				headers,
				body: { accept: true, oauth_query: 'client_id=some-client&sig=x' }
			})
		);
		// The route itself answers (here: a bad signature), not the recent sign-in check.
		expect(answer).not.toMatchObject({ code: RECENT_SIGN_IN_REQUIRED });
	});
});
