import { error, fail, type RequestEvent } from '@sveltejs/kit';
import { count, eq } from 'drizzle-orm';
import { getLocale } from '#lib/paraglide/runtime.js';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { passkey } from '#lib/server/db/schema.ts';
import { FRESH_SIGN_IN_MINUTES, isFreshSignIn } from '#lib/server/instance/fresh-sign-in.ts';
import { logger } from '#lib/server/logger.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import { codeFailure, createSignInCode, type CodeFailure } from '#lib/server/sign-in/code.ts';
import { normalizeSignInCode } from '#lib/schemas/auth.ts';
import { recentSignInCodeSchema } from '#lib/schemas/admin.ts';
import type { Locale } from '#lib/server/emails/send.ts';
import { sendAdminCodeEmail, type CodePlace } from './emails.ts';

/**
 * The recent sign-in of the Admin tab and of a connection edit that adds access: a code sent by
 * email to the signed-in person, typed in the page's window, signs in again. The code is the
 * sign-in page's (Better Auth's email OTP, single use, its tries and its limits) and comes in an
 * email with no link.
 */

export type CodeSent = 'sent' | 'limited' | 'error';

/** What the recent sign-in's two steps answer to the page. */
export type RecentAnswer =
	| 'sent'
	| 'confirmed'
	| 'limited'
	| 'error'
	| 'failed'
	| 'malformed'
	| 'invalid'
	| 'attempts'
	| 'closed';

/** Sends the person a new code, which replaces any earlier one of that address. */
export async function sendRecentSignInCode(
	person: { email: string },
	clientIp: string,
	locale: Locale,
	place: CodePlace = 'admin'
): Promise<CodeSent> {
	const email = person.email.trim().toLowerCase();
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
		await sendAdminCodeEmail(person.email, await createSignInCode(email), locale, place);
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
	person: { email: string },
	code: string,
	clientIp: string,
	headers: Headers
): Promise<CodeChecked> {
	const email = person.email.trim().toLowerCase();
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

/** What a page with the recent sign-in's window needs from its load. */
export async function recentSignInState(locals: App.Locals) {
	if (!locals.user) error(401, 'not_signed_in');
	const session = locals.session;
	const [{ n }] = await db
		.select({ n: count() })
		.from(passkey)
		.where(eq(passkey.userId, locals.user.id));
	return {
		/** Until when the sign-in is recent (ms since the epoch), 0 when it is not. */
		freshUntil:
			session && isFreshSignIn(session)
				? new Date(session.createdAt).getTime() + FRESH_SIGN_IN_MINUTES * 60_000
				: 0,
		freshMinutes: FRESH_SIGN_IN_MINUTES,
		email: locals.user.email,
		hasPasskey: n > 0
	};
}

/** The `sendCode` action of a page with the window: step one, a code by email. */
export async function sendCodeAction(event: RequestEvent, place: CodePlace) {
	if (!event.locals.user) error(401, 'not_signed_in');
	const sent = await sendRecentSignInCode(
		event.locals.user,
		event.locals.clientIp,
		getLocale() === 'en' ? 'en' : 'pt-pt',
		place
	);
	if (sent === 'sent') return { recent: 'sent' as const };
	return fail(sent === 'limited' ? 429 : 500, { recent: sent });
}

/** The `confirmCode` action: step two, the typed code signs in again. */
export async function confirmCodeAction(event: RequestEvent) {
	if (!event.locals.user) error(401, 'not_signed_in');
	const input = recentSignInCodeSchema.safeParse(
		Object.fromEntries(await event.request.formData())
	);
	if (!input.success) return fail(400, { recent: 'malformed' as const });
	const checked = await confirmRecentSignInCode(
		event.locals.user,
		input.data.code,
		event.locals.clientIp,
		event.request.headers
	);
	if (checked === 'confirmed') return { recent: 'confirmed' as const };
	const status = checked === 'limited' ? 429 : checked === 'failed' ? 500 : 400;
	return fail(status, { recent: checked });
}
