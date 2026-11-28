import { createHmac, hkdfSync } from 'node:crypto';
import { and, eq, like, sql } from 'drizzle-orm';
import { APIError } from 'better-auth/api';
import { BETTER_AUTH_SECRET } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { user, verification } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { SIGNUP_CLOSED } from './errors.ts';

/** Tries one code allows. After the last wrong one only a new code signs in. */
export const SIGN_IN_CODE_ATTEMPTS = 3;

let codeKey: Buffer | undefined;

/**
 * What the `verification` table keeps of a sign-in code: an HMAC keyed by a key derived from
 * BETTER_AUTH_SECRET. A code has a million values, so a plain hash could be reversed by
 * anyone who reads the table; this one cannot without the secret.
 */
export function hashSignInCode(code: string): Promise<string> {
	codeKey ??= Buffer.from(hkdfSync('sha256', BETTER_AUTH_SECRET, '', 'sign-in-code', 32));
	return Promise.resolve(createHmac('sha256', codeKey).update(code).digest('base64url'));
}

/**
 * The routes of Better Auth's email OTP plugin, closed over HTTP. The sign-in page creates the
 * code through the server-only API and checks it through `auth.api`, behind our own limits; the
 * plugin's own send route would email a code without the link and without our gate, and the
 * others (email verification, password reset, email change) are flows we do not have.
 */
export const EMAIL_OTP_HTTP_PATHS = [
	'/email-otp/send-verification-otp',
	'/email-otp/check-verification-otp',
	'/email-otp/verify-email',
	'/sign-in/email-otp',
	'/email-otp/request-password-reset',
	'/email-otp/reset-password',
	'/forget-password/email-otp',
	'/email-otp/request-email-change',
	'/email-otp/change-email'
];

/**
 * The magic-link plugin's send route, closed over HTTP: a direct post would run our sender and
 * replace an address's code without the sign-in page's limits. The page, the setup wizard and
 * the instance settings ask for the email through `auth.api`.
 */
export const MAGIC_LINK_HTTP_PATHS = ['/sign-in/magic-link'];

/** The sign-in by a code, the one that ends the links of its address. */
const CODE_SIGN_IN_PATH = '/sign-in/email-otp';

/** The verification row in which the email OTP plugin keeps an address's sign-in code. */
function codeIdentifier(email: string): string {
	return `sign-in-otp-${email.trim().toLowerCase()}`;
}

/**
 * Creates the sign-in code for an address through the plugin's server-only API, replacing any
 * earlier one, and returns it in plain text. Only its hash is stored.
 */
export async function createSignInCode(email: string): Promise<string> {
	// Imported here: auth.ts imports this module.
	const { auth } = await import('#lib/server/auth.ts');
	return auth.api.createVerificationOTP({ body: { email, type: 'sign-in' } });
}

/** Whether an address has a code that can still be tried, one with no tries left, or none. */
export async function signInCodeState(
	email: string,
	now = new Date()
): Promise<'live' | 'spent' | 'none'> {
	const [row] = await db
		.select({ value: verification.value, expiresAt: verification.expiresAt })
		.from(verification)
		.where(eq(verification.identifier, codeIdentifier(email)))
		.limit(1);
	if (!row || row.expiresAt < now) return 'none';
	const tries = Number(row.value.slice(row.value.lastIndexOf(':') + 1));
	return tries >= SIGN_IN_CODE_ATTEMPTS ? 'spent' : 'live';
}

/** What the sign-in page says when a code does not sign in. */
export type CodeFailure = 'invalid' | 'attempts' | 'closed';

/**
 * The reason a code was refused, from Better Auth's error and the state the code is left in,
 * or null for any other failure. A wrong, expired, used or missing code (never sent, or sent
 * for an address no one asked a code for) all read as invalid, so the answer does not tell
 * whether a code was asked for an address. A wrong code that used the last try reads as too
 * many tries at once, so the person asks for a new code instead of typing a fourth one.
 */
export async function codeFailure(err: unknown, email: string): Promise<CodeFailure | null> {
	if (!(err instanceof APIError)) return null;
	const code = (err.body as { code?: unknown } | undefined)?.code;
	if (code === SIGNUP_CLOSED) return 'closed';
	if (code === 'OTP_EXPIRED') return 'invalid';
	if (code === 'TOO_MANY_ATTEMPTS') return 'attempts';
	if (code !== 'INVALID_OTP') return null;
	return (await signInCodeState(email)) === 'spent' ? 'attempts' : 'invalid';
}

/**
 * After a sign-in by a code, the links sent to that address stop working. A link that an email
 * provider copied for click tracking dies as soon as the person types the code. Opening a link
 * leaves the code alone: a mail scanner that opens links must not spend it.
 */
export async function discardSignInLinks(userId: string, path: string | undefined) {
	if (path !== CODE_SIGN_IN_PATH) return;
	try {
		const [owner] = await db
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, userId))
			.limit(1);
		if (!owner) return;
		const email = owner.email.toLowerCase();
		// A link's row holds its email in a JSON value (Better Auth's magic-link plugin).
		await db
			.delete(verification)
			.where(
				and(
					like(verification.identifier, 'magic-link:%'),
					sql`lower(${verification.value}::jsonb ->> 'email') = ${email}`
				)
			);
	} catch (err) {
		logger.warn({ err }, 'the links of a sign-in email were not discarded');
	}
}
