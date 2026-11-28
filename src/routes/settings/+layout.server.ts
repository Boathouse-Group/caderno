import { redirect } from '@sveltejs/kit';
import { appPaths } from '#lib/paths.ts';
import { isInstanceAdmin } from '#lib/server/instance/setup.ts';
import { teamFor, teamsEnabled } from '#lib/server/teams/teams.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	if (!locals.user) redirect(303, appPaths.login);
	const [instanceAdmin, team] = await Promise.all([
		isInstanceAdmin(locals.user.id),
		teamsEnabled() ? teamFor(locals.user.id) : null
	]);
	// The Team tab is the administration of a team: only its admins have it.
	return { instanceAdmin, teamAdmin: team?.role === 'admin' };
};
