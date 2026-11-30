import { error } from '@sveltejs/kit';
import { plansEnabled } from '#lib/server/plans/plans.ts';
import type { PageServerLoad } from './$types';

/** The comparison describes the hosted service: a self-hosted install answers 404. */
export const load: PageServerLoad = () => {
	if (!plansEnabled()) error(404);
};
