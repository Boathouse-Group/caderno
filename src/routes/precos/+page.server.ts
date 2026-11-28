import { getLocale } from '#lib/paraglide/runtime.js';
import { plansConfig } from '#lib/server/plans/config.ts';
import { formatAmount, pricesIn, pricingConfig } from '#lib/server/site/pricing.ts';
import { seatRange, TEAM_SUBSCRIPTION_PLAN, teamTrialTerms } from '#lib/server/teams/teams.ts';
import type { PageServerLoad } from './$types';

/**
 * The plans come from PLANS_CONFIG and the amounts from PRICING_CONFIG, both outside the
 * repository. The team's minimum of seats and its trial come from the same `teams` section
 * that the trial and the checkout enforce.
 */
export const load: PageServerLoad = () => {
	const config = plansConfig();
	const pricing = pricingConfig();
	const locale = getLocale();
	const prices = pricesIn(pricing, locale);
	const plans = config
		? Object.entries(config.plans).map(([id, limits]) => ({
				id,
				isDefault: id === config.defaultPlan,
				checkout: limits.checkout,
				notes: limits.notes,
				notesPerAcceptedInvite: limits.notesPerAcceptedInvite,
				notesMax: limits.notesMax,
				assistants: limits.assistants,
				historyDays: limits.historyDays,
				sharedFolders: limits.sharedFolders,
				price: prices[id] ?? null
			}))
		: [];
	return {
		hosted: config !== null,
		plans,
		/** The default plan's price, shown once the hosted pricing is known. */
		free: pricing ? formatAmount(0, pricing.currency, locale) : null,
		team: config?.teams
			? {
					memberPlan: config.teams.memberPlan,
					minSeats: seatRange().min,
					/** The trial the card offers, or null: then the card leads to the business contact. */
					trial: teamTrialTerms(),
					price: prices[TEAM_SUBSCRIPTION_PLAN] ?? null
				}
			: null,
		pricesShown: pricing !== null
	};
};
