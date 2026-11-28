import { and, eq, isNull } from 'drizzle-orm';
import { SIGNUP_ALLOW, SIGNUPS } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { share, teamInvitation } from '#lib/server/db/schema.ts';
import { plansEnabled } from '#lib/server/plans/plans.ts';
import { isTeamOwnerEmail } from '#lib/server/teams/state.ts';
import { isReviewAccount } from '#lib/server/review-account.ts';
import { allowListMatches, parseAllowList } from '#lib/schemas/instance.ts';
import type { SignupNotice } from '#lib/sign-in-text.ts';
import { accountExists, isPendingAdmin, setupRequired } from './setup.ts';

export type SignupMode = 'open' | 'invite-only';

/** Open on the hosted service and invite-only on a self-hosted install, unless SIGNUPS says. */
export function signupMode(): SignupMode {
	return SIGNUPS ?? (plansEnabled() ? 'open' : 'invite-only');
}

export const signupAllowList = parseAllowList(SIGNUP_ALLOW);

/**
 * What the sign-in page tells people who have no account yet. With invite-only sign-ups, the
 * hosted service says that it opens soon and a self-hosted install that accounts are by
 * invitation; with open sign-ups, nothing. It never depends on the address typed.
 */
export function signupNotice(
	mode: SignupMode = signupMode(),
	hosted: boolean = plansEnabled()
): SignupNotice {
	if (mode !== 'invite-only') return null;
	return hosted ? 'opening-soon' : 'by-invitation';
}

async function invitedByMember(email: string): Promise<boolean> {
	const wanted = email.trim().toLowerCase();
	const [pending] = await db
		.select({ id: share.id })
		.from(share)
		.where(and(eq(share.granteeEmail, wanted), isNull(share.granteeId)))
		.limit(1);
	if (pending) return true;
	const [invited] = await db
		.select({ id: teamInvitation.id })
		.from(teamInvitation)
		.where(eq(teamInvitation.email, wanted))
		.limit(1);
	return invited !== undefined;
}

/**
 * Whether a new account may be created for this address. During setup, only the account the
 * wizard is signing in. Invite-only: people a member shared a folder with or invited to a
 * team, and the allow list. Never an address of a team space's owner account.
 */
export async function mayCreateAccount(email: string): Promise<boolean> {
	if (isTeamOwnerEmail(email)) return false;
	if (isReviewAccount(email)) return true;
	if (await setupRequired()) return isPendingAdmin(email);
	if (signupMode() === 'open') return true;
	if (allowListMatches(signupAllowList, email)) return true;
	return invitedByMember(email);
}

/** Why a new account is refused: no proof of the email, or sign-ups closed to it. */
export type AccountRefusal = 'email_unverified' | 'signup_closed';

/**
 * The rule every new account passes, whatever creates it: a magic link (which proves the
 * email), a sign-in provider (which must say it verified the email) or the setup wizard.
 * Passkeys never create accounts.
 */
export async function accountRefusal(candidate: {
	email: string;
	emailVerified?: boolean | null;
}): Promise<AccountRefusal | null> {
	if (!(await mayCreateAccount(candidate.email))) return 'signup_closed';
	if (candidate.emailVerified !== true) return 'email_unverified';
	return null;
}

/** A sign-in link goes to existing accounts, and to new addresses that may create one. */
export async function maySendSignInLink(email: string): Promise<boolean> {
	// Nobody signs in as the account that owns a team space.
	if (isTeamOwnerEmail(email)) return false;
	return (await accountExists(email)) || mayCreateAccount(email);
}
