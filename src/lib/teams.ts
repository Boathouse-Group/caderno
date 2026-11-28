/**
 * Types of the team plan shared by the server and the pages. Its numbers (the minimum of
 * seats, the trial's days and seats) live in the `teams` section of `PLANS_CONFIG`.
 */

/**
 * Where a team stands: in its trial, paid, or read-only after a trial that ended without
 * payment or a payment that failed for 14 days.
 */
export type TeamState = 'trial' | 'active' | 'ended';

export type TeamRole = 'admin' | 'member';

/** The team plan's free trial, as configured. */
export interface TeamTrialTerms {
	days: number;
	seats: number;
}

/**
 * Whether the team offer's text ("start with a free trial or buy the seats") may show: it
 * names both ways in, so only where plans exist and a trial is configured.
 */
export function offerNamesTrialAndPurchase(offer: {
	plans: boolean;
	trial: TeamTrialTerms | null;
}): boolean {
	return offer.plans && offer.trial !== null;
}

/** "At least N seats" says something only when the minimum is above one. */
export function minimumSeatsMatter(min: number): boolean {
	return min > 1;
}

/**
 * Whether the seats field's hint shows. "At least N" is dropped when N is one, and the hint
 * with an upper limit ("Between N and M") stays.
 */
export function seatsHintShown(range: { min: number; max: number | null }): boolean {
	return range.max !== null || minimumSeatsMatter(range.min);
}
