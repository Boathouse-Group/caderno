import { plansConfig } from '#lib/server/plans/config.ts';
import { teamTrialTerms } from '#lib/server/teams/teams.ts';
import type { PageServerLoad } from './$types';

/**
 * The plans section names the plans of PLANS_CONFIG, the same configuration the pricing page
 * reads, and shows no amounts. Without it (self-hosted) there are no plans to name. The team
 * plan's line mentions the trial only where one can be started.
 */
export const load: PageServerLoad = () => {
	const config = plansConfig();
	return {
		plans: config
			? {
					ids: Object.keys(config.plans),
					teams: config.teams !== undefined,
					teamTrial: teamTrialTerms() !== null
				}
			: null
	};
};
