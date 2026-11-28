import { m } from '#lib/paraglide/messages.js';

/**
 * What the sign-in page tells people who have no account yet (`signupNotice` in
 * src/lib/server/instance/signups.ts): the hosted service says that it opens soon, a
 * self-hosted install that accounts are by invitation, and open sign-ups say nothing.
 */
export type SignupNotice = 'opening-soon' | 'by-invitation' | null;

/** The line under the sign-in buttons. */
export function signupHintText(notice: SignupNotice, app: string): string | null {
	if (notice === 'opening-soon') return m.login_opening_soon_hint({ app });
	if (notice === 'by-invitation') return m.login_invite_only_hint();
	return null;
}

/** What a sign-in provider's refusal of a new account says, by the same notice. */
export function providerRefusalText(notice: SignupNotice, app: string): string {
	return notice === 'opening-soon'
		? m.login_provider_opening_soon({ app })
		: m.login_provider_closed();
}
