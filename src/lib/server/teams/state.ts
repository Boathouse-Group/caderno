import type { TeamState } from '#lib/teams.ts';

/**
 * The account that owns a team's space has an id with this prefix and an address under a
 * reserved domain (RFC 2606), so no email can reach it and nobody can sign in as it.
 */
export const TEAM_OWNER_ID_PREFIX = 'team_';
export const TEAM_OWNER_EMAIL_DOMAIN = 'team.invalid';

/** The folder that holds the team space in its owner's notebook. Members never see this path. */
export const TEAM_SPACE_FOLDER = 'Team';

export function isTeamOwnerId(userId: string): boolean {
	return userId.startsWith(TEAM_OWNER_ID_PREFIX);
}

export function isTeamOwnerEmail(email: string): boolean {
	return email.trim().toLowerCase().endsWith(`@${TEAM_OWNER_EMAIL_DOMAIN}`);
}

/**
 * A trial past its end and a paid team whose payment failed for 14 days (`lapsed`) are both
 * `ended`: the space is read-only with export and members are back on their own plan.
 */
export function teamState(
	t: { status: 'trial' | 'active' | 'lapsed'; trialEndsAt: Date | null },
	now = new Date()
): TeamState {
	if (t.status === 'active') return 'active';
	if (t.status === 'lapsed') return 'ended';
	return t.trialEndsAt && t.trialEndsAt > now ? 'trial' : 'ended';
}
