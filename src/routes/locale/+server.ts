import { redirect } from '@sveltejs/kit';
import { appPaths } from '#lib/paths.ts';
import { backTo } from '#lib/notes/sidebar.ts';
import { cookieMaxAge, cookieName, toLocale } from '#lib/paraglide/runtime.js';
import type { RequestHandler } from './$types';

/**
 * A request the person made from this site, or typed: a link on another site must not choose
 * the language for them. Browsers without Fetch Metadata send no header and count as this site.
 */
function fromThisSite(request: Request): boolean {
	const site = request.headers.get('sec-fetch-site');
	return site === null || site === 'same-origin' || site === 'none';
}

/**
 * The language switch's links, with or without scripts: the one place that stores the language,
 * in the language cookie, before going back to the page. An unknown language stores nothing.
 */
export const GET: RequestHandler = ({ request, cookies, url }) => {
	const locale = toLocale(url.searchParams.get('locale'));
	if (locale && fromThisSite(request)) {
		cookies.set(cookieName, locale, {
			path: '/',
			maxAge: cookieMaxAge,
			httpOnly: false,
			sameSite: 'lax'
		});
	}
	redirect(303, backTo(url.searchParams.get('back'), url, appPaths.notes));
};
