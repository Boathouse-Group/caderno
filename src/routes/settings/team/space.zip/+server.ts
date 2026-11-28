import { error, redirect } from '@sveltejs/kit';
import { exportTeamSpace, TeamError } from '#lib/server/teams/teams.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import type { RequestHandler } from './$types';

/**
 * The team space as a zip of markdown files, for team admins. A form post from the site only,
 * and a few per hour: each export is written to the audit log.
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
		const { zip, filename } = await exportTeamSpace(locals.user.id);
		return new Response(zip as unknown as BodyInit, {
			headers: {
				'content-type': 'application/zip',
				'content-disposition': `attachment; filename="${filename}"`,
				'cache-control': 'no-store'
			}
		});
	} catch (err) {
		if (err instanceof TeamError) error(403, 'forbidden');
		throw err;
	}
};
