import type { PlansConfig } from '#lib/server/plans/config.ts';
import type { ShownPrice } from '#lib/server/site/pricing.ts';

/** The plan id the pricing file uses for one seat of the team plan. */
const TEAM_PRICE = 'team';

export interface AdminPlanCard {
	id: string;
	notes: number | null;
	assistants: number | null;
	historyDays: number | null;
	sharedFolders: number | null;
	storageBytes: number | null;
	price: { month: string; year: string } | null;
}

/** The team plan as the configuration sets it, read-only. */
export interface AdminTeamCard {
	/** The plan whose limits members get while the team is live. */
	memberPlan: string;
	minSeats: number;
	maxSeats: number | null;
	/** The trial a team can start: only with the checkout on (decision 0080). */
	trial: { days: number; seats: number } | null;
	checkout: boolean;
	/** One seat's amounts. */
	price: { month: string; year: string } | null;
}

export interface AdminPlans {
	plans: AdminPlanCard[];
	team: AdminTeamCard | null;
	/** Enterprise is a contact offer of the pricing page: it has no limits of its own. */
	enterprise: boolean;
}

function amounts(price: ShownPrice | undefined): AdminPlanCard['price'] {
	return price ? { month: price.month, year: price.year } : null;
}

/**
 * Every plan the pricing page offers, for the Admin tab: the limit sets of `plans`, the team
 * plan from `teams` and Enterprise. Only the plans of `plans` can be set on an account.
 */
export function adminPlans(
	config: PlansConfig | null,
	prices: Record<string, ShownPrice>
): AdminPlans {
	if (!config) return { plans: [], team: null, enterprise: false };
	const teams = config.teams;
	return {
		plans: Object.entries(config.plans).map(([id, p]) => ({
			id,
			notes: p.notes,
			assistants: p.assistants,
			historyDays: p.historyDays,
			sharedFolders: p.sharedFolders,
			storageBytes: p.storageBytes ?? null,
			price: amounts(prices[id])
		})),
		team: teams
			? {
					memberPlan: teams.memberPlan,
					minSeats: teams.minSeats,
					maxSeats: teams.maxSeats,
					trial: teams.checkout && teams.trial ? { ...teams.trial } : null,
					checkout: teams.checkout,
					price: amounts(prices[TEAM_PRICE])
				}
			: null,
		enterprise: true
	};
}
