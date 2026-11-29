import { ORIGIN } from '$app/env/private';
import { legalPagesEnabled } from '#lib/server/legal/legal.ts';
import { sitemapXml } from '#lib/server/site/sitemap.ts';
import type { RequestHandler } from './$types';

/** The public pages of this install, at their absolute addresses on ORIGIN. */
export const GET: RequestHandler = () =>
	new Response(sitemapXml(ORIGIN, legalPagesEnabled()), {
		headers: {
			'content-type': 'application/xml; charset=utf-8',
			'cache-control': 'public, max-age=3600'
		}
	});
