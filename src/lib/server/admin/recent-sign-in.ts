import { auth } from '#lib/server/auth.ts';
import { logger } from '#lib/server/logger.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import { codeFailure, createSignInCode, type CodeFailure } from '#lib/server/sign-in/code.ts';
import { normalizeSignInCode } from '#lib/schemas/auth.ts';
import type { Locale } from '#lib/server/emails/send.ts';
import { sendAdminCodeEmail } from './emails.ts';

/**
 * The Admin tab's recent sign-in: a code sent by email to the signed-in admin, typed in the
 * tab's window, signs in again. The code is the sign-in page's (Better Auth's email OTP,
 * single use, its tries and its limits) and comes in an email with no link.
 */

export type CodeSent = 'sent' | 'limited' | 'error';

/** Sends the admin a new code, which replaces any earlier one of that address. */
export async function sendRecentSignInCode(
	admin: { email: string },
	clientIp: string,
	locale: Locale
): Promise<CodeSent> {
	const email = admin.email.trim().toLowerCase();
	try {
		await enforce([
			['signin_ip', clientIp],
			['signin_email', email]
		]);
	} catch (err) {
		if (err instanceof RateLimitError) return 'limited';
		throw err;
	}
	try {
		await sendAdminCodeEmail(admin.email, await createSignInCode(email), locale);
		return 'sent';
	} catch (err) {
		logger.error({ err }, 'recent sign-in code not sent');
		return 'error';
	}
}

export type CodeChecked = 'confirmed' | 'limited' | 'failed' | CodeFailure;

/**
 * Checks the typed code. A right one is a new sign-in: Better Auth sets a new session's
 * cookie on this response, and the next request of the page is recent. The answers to a
 * wrong, expired or used code are the sign-in page's.
 */
export async function confirmRecentSignInCode(
	admin: { email: string },
	code: string,
	clientIp: string,
	headers: Headers
): Promise<CodeChecked> {
	const email = admin.email.trim().toLowerCase();
	try {
		await enforce([
			['signin_code_ip', clientIp],
			['signin_code_email', email]
		]);
	} catch (err) {
		if (err instanceof RateLimitError) return 'limited';
		throw err;
	}
	try {
		await auth.api.signInEmailOTP({ body: { email, otp: normalizeSignInCode(code) }, headers });
		return 'confirmed';
	} catch (err) {
		const kind = await codeFailure(err, email);
		if (!kind) logger.error({ err }, 'recent sign-in by code failed');
		return kind ?? 'failed';
	}
}
