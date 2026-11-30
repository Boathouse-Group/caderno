import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORIGIN } from '$app/env/private';
import { createUser } from '../../../../tests/helpers/users';
import { sessionHeaders } from '../../../../tests/helpers/auth';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { session } from '#lib/server/db/schema.ts';
import { RECENT_SIGN_IN_REQUIRED } from '#lib/recent-sign-in.ts';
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
	userId = await createUser('Sessions');
	headers = await sessionHeaders(userId);
});

/** The session these headers carry, as the request hook puts it in `locals`. */
async function current(of: Headers) {
	const found = await auth.api.getSession({ headers: of });
	if (!found) throw new Error('no session');
	return found;
}

/** "End other sessions" posted as the page does, with the session the request hook found. */
async function post(of = headers, seenAs?: { createdAt: Date }) {
	const { session: stored, user } = await current(of);
	const signedIn = { ...stored, ...seenAs };
	const request = new Request('http://localhost/settings/sign-in', {
		method: 'POST',
		headers: new Headers({
			...Object.fromEntries(of),
			'content-type': 'application/x-www-form-urlencoded'
		}),
		body: new URLSearchParams()
	});
	const locals = { user, session: signedIn, clientIp: '203.0.113.9' };
	const event = { request, locals, url: new URL(request.url) };
	return (await actions.endOtherSessions(event as never)) as {
		status?: number;
		data?: { reauth?: boolean };
		sessionsEnded?: number;
	};
}

async function ageSessions(of = userId): Promise<void> {
	await db
		.update(session)
		.set({ createdAt: new Date(Date.now() - 60 * 60_000) })
		.where(eq(session.userId, of));
}

const sessions = (of = userId) =>
	db
		.select({ id: session.id })
		.from(session)
		.where(eq(session.userId, of))
		.then((rows) => rows.length);

/** A call to one of Better Auth's session routes over HTTP, as a browser would make it. */
function overHttp(path: string, of: Headers, body: unknown = {}) {
	return auth.handler(
		new Request(`${ORIGIN}/api/auth${path}`, {
			method: 'POST',
			headers: {
				...Object.fromEntries(of),
				'content-type': 'application/json',
				origin: ORIGIN
			},
			body: JSON.stringify(body)
		})
	);
}

describe('ending the other sessions in the Sign-in tab', () => {
	it('ends every other session of the account, keeps this one and says how many', async () => {
		const others = [
			await sessionHeaders(userId),
			await sessionHeaders(userId),
			await sessionHeaders(userId)
		];
		const someoneElse = await createUser('Someone else');
		const theirs = await sessionHeaders(someoneElse);

		const answer = await post();
		expect(answer).toEqual({ sessionsEnded: 3 });
		expect(await sessions()).toBe(1);
		expect((await current(headers)).user.id).toBe(userId);
		// Another account keeps its session.
		expect(await auth.api.getSession({ headers: theirs })).not.toBeNull();

		// An ended session is refused at its next request, through the server and over HTTP.
		for (const ended of others) {
			expect(await auth.api.getSession({ headers: ended })).toBeNull();
			const response = await auth.handler(
				new Request(`${ORIGIN}/api/auth/get-session`, { headers: ended })
			);
			expect(await response.json()).toBeNull();
			await expect(auth.api.listPasskeys({ headers: ended })).rejects.toMatchObject({
				statusCode: 401
			});
		}
	});

	it('says there was none when this is the only session', async () => {
		expect(await post()).toEqual({ sessionsEnded: 0 });
		expect(await sessions()).toBe(1);
	});

	it('does not count a session that had already expired', async () => {
		const expired = await sessionHeaders(userId);
		const { session: row } = await current(expired);
		await db
			.update(session)
			.set({ expiresAt: new Date(Date.now() - 60_000) })
			.where(eq(session.id, row.id));
		await sessionHeaders(userId);

		expect(await post()).toEqual({ sessionsEnded: 1 });
	});

	it('refuses an old sign-in with the recent sign-in answer and ends nothing', async () => {
		await sessionHeaders(userId);
		await ageSessions();

		const answer = await post();
		expect(answer.status).toBe(403);
		expect(answer.data).toEqual({ reauth: true });
		expect(await sessions()).toBe(2);
	});

	it('answers the same when the sign-in ages past the limit after the action checked it', async () => {
		await sessionHeaders(userId);
		await ageSessions();

		// The action sees a fresh session; Better Auth's hook reads the stored, old one.
		const answer = await post(headers, { createdAt: new Date() });
		expect(answer.status).toBe(403);
		expect(answer.data).toEqual({ reauth: true });
		expect(await sessions()).toBe(2);
	});
});

describe("Better Auth's session routes need a recent sign-in", () => {
	it('refuses the three routes over HTTP to a session an hour old', async () => {
		const other = await sessionHeaders(userId);
		const { session: otherRow } = await current(other);
		await ageSessions();

		for (const [path, body] of [
			['/revoke-other-sessions', {}],
			['/revoke-sessions', {}],
			['/revoke-session', { token: otherRow.token }]
		] as const) {
			const response = await overHttp(path, headers, body);
			expect(response.status, path).toBe(403);
			expect(((await response.json()) as { code?: string }).code, path).toBe(
				RECENT_SIGN_IN_REQUIRED
			);
		}
		expect(await sessions()).toBe(2);
	});

	it('refuses the server call too, so only a recent sign-in ends sessions', async () => {
		await sessionHeaders(userId);
		await ageSessions();
		await expect(auth.api.revokeOtherSessions({ headers })).rejects.toMatchObject({
			statusCode: 403,
			body: { code: RECENT_SIGN_IN_REQUIRED }
		});
		expect(await sessions()).toBe(2);
	});

	it('lets a recent sign-in reach the route over HTTP', async () => {
		await sessionHeaders(userId);
		const response = await overHttp('/revoke-other-sessions', headers);
		expect(response.status).toBe(200);
		expect(await sessions()).toBe(1);
	});
});
