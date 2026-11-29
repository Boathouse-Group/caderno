import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../tests/helpers/users';
import { sessionHeaders } from '../../../tests/helpers/auth';
import { auth, INVALID_PASSKEY_NAME } from './auth';
import { db } from './db/index';
import { session } from './db/schema';
import { RECENT_SIGN_IN_REQUIRED } from '../recent-sign-in';

let userId: string;
let headers: Headers;

beforeEach(async () => {
	userId = await createUser('Passkey');
	headers = await sessionHeaders(userId);
});

async function ageSessions(): Promise<void> {
	await db
		.update(session)
		.set({ createdAt: new Date(Date.now() - 60 * 60_000) })
		.where(eq(session.userId, userId));
}

async function refusal(call: Promise<unknown>): Promise<unknown> {
	return call.then(
		() => null,
		(err: { body?: { code?: string }; statusCode?: number }) => ({
			status: err.statusCode,
			code: err.body?.code
		})
	);
}

describe('adding a passkey needs a recent sign-in', () => {
	it('lets a session from the last minutes reach the route', async () => {
		const answer = await refusal(
			auth.api.verifyPasskeyRegistration({
				headers,
				body: { response: {} as never, name: 'Mine' }
			})
		);
		// The route itself answers (here: no challenge), not the recent sign-in check.
		expect(answer).not.toBeNull();
		expect(answer).not.toMatchObject({ code: RECENT_SIGN_IN_REQUIRED });
	});

	it('refuses both registration routes for a session an hour old', async () => {
		await ageSessions();
		const expected = { status: 403, code: RECENT_SIGN_IN_REQUIRED };
		expect(await refusal(auth.api.generatePasskeyRegistrationOptions({ headers }))).toEqual(
			expected
		);
		expect(
			await refusal(
				auth.api.verifyPasskeyRegistration({
					headers,
					body: { response: {} as never, name: 'Stolen' }
				})
			)
		).toEqual(expected);
	});

	it('refuses a name that is too long or has control characters, with 400', async () => {
		const lineSeparator = String.fromCodePoint(0x2028);
		const paragraphSeparator = String.fromCodePoint(0x2029);
		for (const name of [
			'x'.repeat(61),
			'x'.repeat(5000),
			'Laptop\n\nroutine check',
			'Tab\there',
			`Line${lineSeparator}separator`,
			`Paragraph${paragraphSeparator}separator`
		]) {
			expect(
				await refusal(
					auth.api.verifyPasskeyRegistration({ headers, body: { response: {} as never, name } })
				),
				JSON.stringify(name.slice(0, 20))
			).toEqual({ status: 400, code: INVALID_PASSKEY_NAME });
		}
	});

	it('lets a name of 60 characters, or none, reach the route', async () => {
		for (const name of ['x'.repeat(60), '  Work laptop  ', undefined]) {
			const answer = await refusal(
				auth.api.verifyPasskeyRegistration({ headers, body: { response: {} as never, name } })
			);
			// The route itself answers (here: no challenge), not the name check.
			expect(answer).not.toBeNull();
			expect((answer as { code?: string }).code).not.toBe(INVALID_PASSKEY_NAME);
		}
	});

	it('leaves the other passkey routes alone for an old session', async () => {
		await ageSessions();
		expect(await auth.api.listPasskeys({ headers })).toEqual([]);
	});
});
