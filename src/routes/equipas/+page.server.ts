import { plansConfig } from '#lib/server/plans/config.ts';
import { teamTrialTerms } from '#lib/server/teams/teams.ts';
import type { PageServerLoad } from './$types';

/**
 * Where the team plan is configured the page offers its trial, as the pricing page does, with
 * the trial's terms from the configuration; with no trial to start, the business contact. A
 * self-hosted install has teams without a trial or plans.
 */
export const load: PageServerLoad = () => {
	const config = plansConfig();
	return {
		hosted: config !== null,
		teamPlan: Boolean(config?.teams),
		trial: config?.teams ? teamTrialTerms() : null
	};
};
