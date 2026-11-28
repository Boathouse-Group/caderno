/** Error codes of our `user.create.before` hook, carried back in `?error=` by Better Auth. */
export const SIGNUP_CLOSED = 'SIGNUP_CLOSED';
export const EMAIL_UNVERIFIED = 'EMAIL_UNVERIFIED';

/** What the sign-in page tells a person whose provider sign-in came back with `?error=`. */
export type SignInErrorKind = 'closed' | 'unverified' | 'failed';

/** Codes that mean the provider did not prove the email, so no account was made or joined. */
const UNVERIFIED = new Set([
	EMAIL_UNVERIFIED,
	'account_not_linked',
	'email_not_verified',
	'email_not_found'
]);

/**
 * The kind of a sign-in error code, or null without one. The codes come from Better Auth's
 * callback and from our `user.create.before` hook (SIGNUP_CLOSED, EMAIL_UNVERIFIED).
 */
export function signInErrorKind(code: string | null): SignInErrorKind | null {
	if (!code) return null;
	if (code === SIGNUP_CLOSED) return 'closed';
	if (UNVERIFIED.has(code)) return 'unverified';
	return 'failed';
}
