import { error, redirect } from '@sveltejs/kit';
import { exportTeamEvents, TeamError } from '#lib/server/teams/teams.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import type { RequestHandler } from './$types';

/**
 * The team's audit log as CSV, for team admins. A form post from the site only, and a few
 * per hour: each export is written to the log itself.
 */
export const POST: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'not_signed_in');
	try {
		await enforce([['export_user', locals.user.id]]);
	} catch (err) {
		if (err instanceof RateLimitError) redirect(303, '/settings/team?export=limited');
		throw err;
	}
	try {
		const { csv, filename } = await exportTeamEvents(locals.user.id);
		return new Response(csv, {
			headers: {
				'content-type': 'text/csv; charset=utf-8',
				'content-disposition': `attachment; filename="${filename}"`,
				'cache-control': 'no-store'
			}
		});
	} catch (err) {
		if (err instanceof TeamError) error(403, 'forbidden');
		throw err;
	}
};
