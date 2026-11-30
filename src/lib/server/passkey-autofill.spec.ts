import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ORIGIN } from '$app/env/private';
import { PASSKEY_CHALLENGE_SECONDS } from '../passkey-autofill';
import { auth } from './auth';
import { db } from './db/index';
import { verification } from './db/schema';
import { betterAuthRules } from './rate-limit/limiter';
import { effectiveRules } from './rate-limit/rules';
import { pruneExpired } from './retention';

/**
 * What one conditional request of the sign-in page costs the server: the request for options
 * writes one `verification` row and a challenge cookie that live as long as the page's
 * autofill expects, the tick deletes the row once it expired, and Better Auth's default limit
 * covers the route.
 */

const OPTIONS_PATH = '/api/auth/passkey/generate-authenticate-options';

/** The verification token in the signed challenge cookie of an answer. */
function challengeToken(response: Response): string {
	const cookie = response.headers
		.getSetCookie()
		.find((c) => /better-auth-passkey=/.test(c.split(';')[0]));
	if (!cookie) throw new Error('no challenge cookie');
	const value = decodeURIComponent(cookie.split(';')[0].split('=')[1]);
	const maxAge = /max-age=(\d+)/i.exec(cookie)?.[1];
	expect(Number(maxAge)).toBe(PASSKEY_CHALLENGE_SECONDS);
	return value.slice(0, value.lastIndexOf('.'));
}

describe('the challenge of a passkey request with no session', () => {
	it('writes one verification row that expires with the challenge, and the tick deletes it', async () => {
		const before = Date.now();
		const response = await auth.handler(new Request(new URL(OPTIONS_PATH, ORIGIN)));
		expect(response.status).toBe(200);
		const options = (await response.json()) as { challenge: string; allowCredentials?: unknown[] };
		expect(options.challenge).toBeTruthy();
		// No session, so no list of passkeys: any passkey of the site may answer.
		expect(options.allowCredentials ?? []).toEqual([]);

		const rows = await db
			.select()
			.from(verification)
			.where(eq(verification.identifier, challengeToken(response)));
		expect(rows).toHaveLength(1);
		const [row] = rows;
		const lifetime = row.expiresAt.getTime() - before;
		expect(lifetime).toBeGreaterThanOrEqual(PASSKEY_CHALLENGE_SECONDS * 1000 - 1000);
		expect(lifetime).toBeLessThanOrEqual(PASSKEY_CHALLENGE_SECONDS * 1000 + 5000);

		await pruneExpired(new Date(before + (PASSKEY_CHALLENGE_SECONDS - 10) * 1000));
		expect(await db.select().from(verification).where(eq(verification.id, row.id))).toHaveLength(1);
		await pruneExpired(new Date(row.expiresAt.getTime() + 1000));
		expect(await db.select().from(verification).where(eq(verification.id, row.id))).toHaveLength(0);
	});

	it('is limited by Better Auth’s default rule, per client address', async () => {
		const rules = betterAuthRules(effectiveRules(undefined));
		expect(rules['/passkey/generate-authenticate-options']).toBeUndefined();
		expect(rules['/passkey/verify-authentication']).toBeUndefined();
		const { rateLimit } = await auth.$context;
		expect({ window: rateLimit.window, max: rateLimit.max }).toEqual({ window: 10, max: 100 });
	});
});
