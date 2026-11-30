/**
 * How recent a sign-in must be to change the instance settings. The outgoing email and the
 * sign-in provider decide who can sign in as anyone, so a session left open on a shared
 * computer, or stolen, is not enough: the admin proves it is them again (a fresh sign-in
 * link or a passkey), and has this long to save.
 */
export const FRESH_SIGN_IN_MINUTES = 10;

export function isFreshSignIn(
	session: { createdAt: Date | string } | undefined,
	now = new Date()
): boolean {
	if (!session) return false;
	const age = now.getTime() - new Date(session.createdAt).getTime();
	return age >= 0 && age <= FRESH_SIGN_IN_MINUTES * 60_000;
}

/**
 * Better Auth's routes that need a recent sign-in (the auth hook in auth.ts). The passkey
 * registration routes give new access, and their own check allows a session up to a day old.
 * The session routes end other sessions of the account.
 */
export const RECENT_SIGN_IN_PATHS: readonly string[] = [
	'/passkey/generate-register-options',
	'/passkey/verify-registration',
	'/revoke-other-sessions',
	'/revoke-sessions',
	'/revoke-session'
];

/** Better Auth's consent route: a yes gives an assistant access, a no gives nothing. */
export const CONSENT_PATH = '/oauth2/consent';

/** Whether a call to this Better Auth route needs a recent sign-in (the auth hook in auth.ts). */
export function needsRecentSignIn(path: string, body: unknown): boolean {
	if (RECENT_SIGN_IN_PATHS.includes(path)) return true;
	return path === CONSENT_PATH && (body as { accept?: unknown } | undefined)?.accept === true;
}
