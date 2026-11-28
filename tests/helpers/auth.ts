import { makeSignature } from 'better-auth/crypto';
import { auth } from '#lib/server/auth.ts';

/**
 * Request headers that carry a fresh, signed session cookie for `userId`, as a browser
 * would send them: for unit tests that call Better Auth's own endpoints through `auth.api`.
 */
export async function sessionHeaders(userId: string): Promise<Headers> {
	const ctx = await auth.$context;
	const session = await ctx.internalAdapter.createSession(userId);
	const signed = `${session.token}.${await makeSignature(session.token, ctx.secret)}`;
	return new Headers({ cookie: `${ctx.authCookies.sessionToken.name}=${signed}` });
}
