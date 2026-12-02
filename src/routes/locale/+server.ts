import { redirect } from '@sveltejs/kit';
import { appPaths } from '#lib/paths.ts';
import { backTo } from '#lib/notes/sidebar.ts';
import { cookieMaxAge, cookieName, toLocale } from '#lib/paraglide/runtime.js';
import { setEmailLocale } from '#lib/server/emails/engine.ts';
import { logger } from '#lib/server/logger.ts';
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
 * For a person who is signed in, it is also the language of their emails; a sign-in stores the
 * cookie's language for them too (auth.ts).
 */
export const GET: RequestHandler = async ({ request, cookies, url, locals }) => {
	const locale = toLocale(url.searchParams.get('locale'));
	if (locale && fromThisSite(request)) {
		cookies.set(cookieName, locale, {
			path: '/',
			maxAge: cookieMaxAge,
			httpOnly: false,
			sameSite: 'lax'
		});
		if (locals.user) {
			await setEmailLocale(locals.user.id, locale).catch((err: unknown) =>
				logger.warn({ err }, 'email language not stored at the language switch')
			);
		}
	}
	redirect(303, backTo(url.searchParams.get('back'), url, appPaths.notes));
};
