import { ORIGIN } from '$app/env/private';
import { robotsTxt } from '#lib/server/site/sitemap.ts';
import type { RequestHandler } from './$types';

/** A route, not a file in `static/`: the sitemap's address comes from ORIGIN. */
export const GET: RequestHandler = () =>
	new Response(robotsTxt(ORIGIN), {
		headers: {
			'content-type': 'text/plain; charset=utf-8',
			'cache-control': 'public, max-age=3600'
		}
	});
