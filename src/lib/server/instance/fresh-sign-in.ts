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
 * Better Auth's passkey registration routes. Their own check allows a session up to a day
 * old, so a stolen session could add its own passkey; a new passkey is new access, so both
 * routes need a recent sign-in (the auth hook in auth.ts).
 */
export const RECENT_SIGN_IN_PATHS: readonly string[] = [
	'/passkey/generate-register-options',
	'/passkey/verify-registration'
];
