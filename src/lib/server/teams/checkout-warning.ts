import { ne } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { team } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { plansEnabled } from '#lib/server/plans/plans.ts';
import { teamCheckout } from './teams.ts';

/**
 * With plans configured and `teams.checkout` off, a team in its trial or one that has ended
 * (the trial ended, or a payment lapsed) can neither buy nor change seats. They exist only
 * from before the checkout was turned off, so the operator hears about them at start.
 * Returns how many there are, and logs one warning when there are any.
 */
export async function warnTeamsWithoutCheckout(
	hosted: boolean = plansEnabled(),
	checkout: boolean = teamCheckout()
): Promise<number> {
	if (!hosted || checkout) return 0;
	const teams = await db.$count(team, ne(team.status, 'active'));
	if (teams > 0) {
		logger.warn(
			{ teams },
			'TEAMS WITHOUT A CHECKOUT: teams in trial or ended exist, and they cannot buy or change seats while teams.checkout is off.'
		);
	}
	return teams;
}
