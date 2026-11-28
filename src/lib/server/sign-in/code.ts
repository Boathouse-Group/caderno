import { and, eq, like, sql } from 'drizzle-orm';
import { APIError } from 'better-auth/api';
import { db } from '#lib/server/db/index.ts';
import { user, verification } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { SIGNUP_CLOSED } from './errors.ts';

/** Tries one code allows. After the last wrong one only a new code signs in. */
export const SIGN_IN_CODE_ATTEMPTS = 3;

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

/** Sign-ins that use a sign-in email: by its code, or by its link. */
const SIGN_IN_EMAIL_PATHS = new Set(['/sign-in/email-otp', '/magic-link/verify']);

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
export type CodeFailure = 'wrong' | 'expired' | 'attempts' | 'closed';

/**
 * The reason a code was refused, from Better Auth's error and the state the code is left in,
 * or null for any other failure. A missing code (used, expired and deleted, or never sent)
 * reads as expired. A wrong code that used the last try reads as too many tries at once, so
 * the person asks for a new code instead of typing a fourth one.
 */
export async function codeFailure(err: unknown, email: string): Promise<CodeFailure | null> {
	if (!(err instanceof APIError)) return null;
	const code = (err.body as { code?: unknown } | undefined)?.code;
	if (code === SIGNUP_CLOSED) return 'closed';
	if (code === 'OTP_EXPIRED') return 'expired';
	if (code === 'TOO_MANY_ATTEMPTS') return 'attempts';
	if (code !== 'INVALID_OTP') return null;
	const state = await signInCodeState(email);
	if (state === 'none') return 'expired';
	return state === 'spent' ? 'attempts' : 'wrong';
}

/**
 * After a sign-in by the code or by the link of a sign-in email, the rest of what was sent to
 * that address stops working: its code and its links. A link that an email provider copied
 * for click tracking dies as soon as the person types the code.
 */
export async function discardSignInEmails(userId: string, path: string | undefined) {
	if (!path || !SIGN_IN_EMAIL_PATHS.has(path)) return;
	try {
		const [owner] = await db
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, userId))
			.limit(1);
		if (!owner) return;
		const email = owner.email.toLowerCase();
		await db.delete(verification).where(eq(verification.identifier, codeIdentifier(email)));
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
		logger.warn({ err }, 'the other sign-in credentials of an email were not discarded');
	}
}
