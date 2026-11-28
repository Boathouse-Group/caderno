import { isTeamOwnerId } from '#lib/server/teams/state.ts';

/**
 * How a provider identity joins an existing account with the same email (Better Auth's
 * `account.accountLinking`). Only when the provider says it verified that email and the
 * account's own email is verified (every magic-link account is); no provider is trusted
 * without that claim, and a different email never joins. Decision 0036.
 */
export const accountLinking = {
	enabled: true,
	trustedProviders: [] as string[],
	requireLocalEmailVerified: true,
	allowDifferentEmails: false,
	updateUserInfoOnLink: false
};

/** Nobody signs in as the account that owns a team space, by any method. */
export function maySignIn(userId: string): boolean {
	return !isTeamOwnerId(userId);
}
