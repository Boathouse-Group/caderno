import { error, redirect } from '@sveltejs/kit';
import { exportNotebook } from '#lib/server/notes/transfer.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import type { RequestHandler } from './$types';

/**
 * The whole notebook as a zip of markdown files. Private folders included: it is the owner's
 * copy. A form post from the site only (the cross-site check refuses others), so an image or
 * a link on another site cannot make the server build it; and a few per hour.
 */
export const POST: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'not_signed_in');
	try {
		await enforce([['export_user', locals.user.id]]);
	} catch (err) {
		if (err instanceof RateLimitError) {
			redirect(303, `${locals.suspended ? '/suspended' : '/settings/data'}?export=limited`);
		}
		throw err;
	}
	const root = `notebook-${new Date().toISOString().slice(0, 10)}`;
	const zip = await exportNotebook(locals.user.id, root);
	return new Response(zip as unknown as BodyInit, {
		headers: {
			'content-type': 'application/zip',
			'content-disposition': `attachment; filename="${root}.zip"`,
			'cache-control': 'no-store'
		}
	});
};
