import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../tests/helpers/users';
import { sessionHeaders } from '../../../tests/helpers/auth';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { connection, session } from '#lib/server/db/schema.ts';
import { RECENT_SIGN_IN_REQUIRED } from '#lib/recent-sign-in.ts';
import { signedConnectUrl } from '../../../tests/helpers/oauth';
import { actions, load } from './+page.server';

// Better Auth sets its cookies on the request event.
vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
	})
}));

// The signed authorization request: its signature is Better Auth's and is not what this proves.
// An address that carries a signature (the expiry tests) goes through the real check.
vi.mock('#lib/server/oauth-flow.ts', async (importOriginal) => {
	const original = await importOriginal<typeof import('#lib/server/oauth-flow.ts')>();
	return {
		...original,
		signedOAuthQuery: (url: URL) =>
			url.searchParams.has('sig')
				? original.signedOAuthQuery(url)
				: Promise.resolve(
						new URLSearchParams({
							client_id: 'some-client',
							redirect_uri: 'https://example.test/cb'
						})
					)
	};
});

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
async function allow(ageMinutes: number, replace = false) {
	const request = new Request('http://localhost/connect?client_id=some-client&/allow', {
		method: 'POST',
		headers: new Headers({
			...Object.fromEntries(headers),
			'content-type': 'application/x-www-form-urlencoded'
		}),
		body: new URLSearchParams({
			name: 'Claude',
			access: 'read',
			folders: 'all',
			replace: replace ? 'on' : 'false'
		})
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

	it('shows the recent sign-in step when the sign-in turns old during "Allow", and keeps nothing', async () => {
		// The action's check still finds the sign-in recent; by the consent, Better Auth finds it old.
		await ageSessions();
		const continued = vi
			.spyOn(auth.api, 'oauth2Continue')
			.mockResolvedValue({ url: '/connect?client_id=some-client&sig=x' } as never);
		try {
			const answer = await allow(2);
			expect(answer.status).toBe(403);
			expect(answer.data?.form.message?.kind).toBe('reauth');
			expect(continued).toHaveBeenCalledOnce();
		} finally {
			continued.mockRestore();
		}
		expect(await db.select().from(connection).where(eq(connection.userId, userId))).toHaveLength(0);
	});

	it('refuses a yes at Better Auth’s consent route for an old session, never a no', async () => {
		await ageSessions();
		const body = { oauth_query: 'client_id=some-client&sig=x' };
		expect(
			await refusal(auth.api.oauth2Consent({ headers, body: { ...body, accept: true } }))
		).toEqual({ status: 403, code: RECENT_SIGN_IN_REQUIRED });
		const no = await refusal(auth.api.oauth2Consent({ headers, body: { ...body, accept: false } }));
		// The route itself answers (here: a bad signature), not the recent sign-in check.
		expect(no).not.toBeNull();
		expect(no?.code).not.toBe(RECENT_SIGN_IN_REQUIRED);
	});

	it('lets a yes reach the consent route for a recent session', async () => {
		const answer = await refusal(
			auth.api.oauth2Consent({
				headers,
				body: { accept: true, oauth_query: 'client_id=some-client&sig=x' }
			})
		);
		// The route itself answers (here: a bad signature), not the recent sign-in check.
		expect(answer).not.toBeNull();
		expect(answer?.code).not.toBe(RECENT_SIGN_IN_REQUIRED);
	});
});

/** What an action throws: a redirect (status, location) or an error (status). */
async function thrown(call: unknown) {
	try {
		await call;
		return null;
	} catch (err) {
		const { status, location } = err as { status?: number; location?: string };
		return { status, location };
	}
}

/** A post to one of the page's actions with the choices of the form and the signed request. */
function post(url: URL, action: string, fields: [string, string][]) {
	const request = new Request(url, {
		method: 'POST',
		headers: new Headers({
			...Object.fromEntries(headers),
			'content-type': 'application/x-www-form-urlencoded'
		}),
		body: new URLSearchParams(fields)
	});
	const locals = {
		user: { id: userId, email: 'consent@example.test' },
		session: { id: 'session-id', createdAt: new Date(Date.now() - 2 * 60_000) },
		clientIp: '203.0.113.9'
	};
	return { request, locals, url: new URL(`${url.href}&/${action}`) } as never;
}

describe('an authorization request that expired while the person signed in again', () => {
	it('restarts the authorization at "Allow" instead of failing, with only the original parameters', async () => {
		const url = await signedConnectUrl(-60, { ba_pl: 'session', login_hint: 'x@example.test' });
		const answer = await thrown(
			actions.allow(
				post(url, 'allow', [
					['name', 'Claude'],
					['access', 'write'],
					['folders', 'all'],
					['redirect_uri', 'https://evil.example.test/cb'],
					['client_id', 'someone-else']
				])
			)
		);
		expect(answer?.status).toBe(303);
		const target = new URL(answer!.location!, 'https://caderno.example.test');
		expect(target.pathname).toBe('/api/auth/oauth2/authorize');
		expect(target.searchParams.get('client_id')).toBe('assistant');
		expect(target.searchParams.get('redirect_uri')).toBe('https://assistant.example.test/callback');
		expect(target.searchParams.get('state')).toBe('abc123');
		expect(target.searchParams.get('code_challenge')).toBe('challenge');
		expect(target.searchParams.get('scope')).toBe('openid profile');
		expect([...target.searchParams.keys()]).not.toContain('sig');
		expect(target.href).not.toContain('evil');
		expect(await db.select().from(connection).where(eq(connection.userId, userId))).toHaveLength(0);
	});

	it('restarts the page when it loads after the code steps', async () => {
		const url = await signedConnectUrl(-60);
		const answer = await thrown(
			load({ url, locals: { user: { id: userId }, session: null } } as never) as Promise<unknown>
		);
		expect(answer?.status).toBe(303);
		expect(answer?.location).toContain('/api/auth/oauth2/authorize?client_id=assistant');
	});

	it('still refuses a request that was never ours, and a "Cancel" after the expiry', async () => {
		const forged = await signedConnectUrl(-60);
		forged.searchParams.set('client_id', 'someone-else');
		expect(await thrown(actions.allow(post(forged, 'allow', [['name', 'Claude']])))).toMatchObject({
			status: 400
		});
		expect(
			await thrown(load({ url: forged, locals: {} } as never) as Promise<unknown>)
		).toMatchObject({
			status: 400
		});
		const expired = await signedConnectUrl(-60);
		expect(await thrown(actions.deny(post(expired, 'deny', [])))).toMatchObject({ status: 400 });
	});
});

describe('"replace the previous one" revokes it only once the new connection is allowed', () => {
	let oldId: string;
	beforeEach(async () => {
		[{ id: oldId }] = await db
			.insert(connection)
			.values({
				userId,
				name: 'Claude',
				kind: 'oauth',
				access: 'read',
				allFolders: true,
				status: 'active',
				clientId: 'some-client'
			})
			.returning({ id: connection.id });
	});

	const rows = () => db.select().from(connection).where(eq(connection.userId, userId));
	const statusOfOld = async () => (await rows()).find((r) => r.id === oldId)?.status;

	it('keeps the old connection working when the sign-in turns old during "Allow"', async () => {
		await ageSessions();
		const continued = vi
			.spyOn(auth.api, 'oauth2Continue')
			.mockResolvedValue({ url: '/connect?client_id=some-client&sig=x' } as never);
		try {
			const answer = await allow(2, true);
			expect(answer.status).toBe(403);
			expect(answer.data?.form.message?.kind).toBe('reauth');
		} finally {
			continued.mockRestore();
		}
		expect(await statusOfOld()).toBe('active');
		expect(await rows()).toHaveLength(1);
	});

	it('keeps the old connection when the sign-in is already old, and when the flow fails', async () => {
		expect((await allow(60, true)).status).toBe(403);
		expect(await statusOfOld()).toBe('active');
		// No real request was signed, so the authorization fails after the new connection was made.
		await expect(allow(2, true)).rejects.toMatchObject({ status: 400 });
		expect(await statusOfOld()).toBe('active');
		expect((await rows()).map((r) => r.status).sort()).toEqual(['active', 'pending']);
	});

	it('revokes the old connection when "Allow" succeeds, and the new one stays pending for its client', async () => {
		const continued = vi
			.spyOn(auth.api, 'oauth2Continue')
			.mockResolvedValue({ url: 'https://example.test/cb?code=abc' } as never);
		try {
			await expect(allow(2, true)).rejects.toMatchObject({
				status: 303,
				location: 'https://example.test/cb?code=abc'
			});
		} finally {
			continued.mockRestore();
		}
		expect(await statusOfOld()).toBe('revoked');
		expect((await rows()).filter((r) => r.id !== oldId).map((r) => r.status)).toEqual(['pending']);
	});

	it('keeps the old connection when "replace" is not ticked', async () => {
		const continued = vi
			.spyOn(auth.api, 'oauth2Continue')
			.mockResolvedValue({ url: 'https://example.test/cb?code=abc' } as never);
		try {
			await expect(allow(2, false)).rejects.toMatchObject({ status: 303 });
		} finally {
			continued.mockRestore();
		}
		expect(await statusOfOld()).toBe('active');
	});
});

describe('the code steps without JavaScript keep what the person chose', () => {
	const folderId = '6f1d0c9e-3b7a-4a55-9f0e-2d5b8c1a7e43';
	const chosen: [string, string][] = [
		['name', 'My assistant'],
		['access', 'read'],
		['folders', 'some'],
		['folderIds', folderId]
	];
	type Carried = { form: { data: Record<string, unknown> }; recent?: string };

	it('brings the choices back with the code sent and with a wrong code', async () => {
		const url = await signedConnectUrl(300);
		const sent = (await actions.sendCode(post(url, 'sendCode', chosen))) as Carried;
		expect(sent.recent).toBe('sent');
		expect(sent.form.data).toMatchObject({
			name: 'My assistant',
			access: 'read',
			folders: 'some',
			folderIds: [folderId]
		});

		const wrong = (await actions.confirmCode(
			post(url, 'confirmCode', [...chosen, ['code', '000000']])
		)) as { status: number; data: Carried };
		expect(wrong.status).toBeGreaterThanOrEqual(400);
		expect(wrong.data.recent).toBeTruthy();
		expect(wrong.data.form.data).toMatchObject({
			name: 'My assistant',
			access: 'read',
			folders: 'some',
			folderIds: [folderId]
		});
	});

	it('falls back to read only and no folder, never the page defaults, when they do not validate', async () => {
		const url = await signedConnectUrl(300);
		for (const bad of [
			[
				['name', 'x'.repeat(61)],
				['access', 'write'],
				['folders', 'all']
			],
			[
				['name', 'Claude'],
				['access', 'admin'],
				['folders', 'all']
			],
			[
				['name', 'Claude'],
				['access', 'write'],
				['folders', 'some']
			],
			[
				['name', 'Claude'],
				['access', 'write'],
				['folders', 'some'],
				['folderIds', 'not-an-id']
			],
			[]
		] as [string, string][][]) {
			// The code's own limit may refuse the later sends: the choices come back in that answer too.
			const answer = (await actions.sendCode(post(url, 'sendCode', bad))) as
				Carried | { data: Carried };
			const { form } = 'data' in answer ? answer.data : answer;
			expect(form.data, JSON.stringify(bad)).toMatchObject({
				access: 'read',
				folders: 'some',
				folderIds: []
			});
			expect(typeof form.data.name).toBe('string');
			expect((form.data.name as string).length).toBeLessThanOrEqual(60);
		}
	});
});
