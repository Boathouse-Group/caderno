import { redirect } from '@sveltejs/kit';
import { appPaths } from '#lib/paths.ts';
import { backTo, SIDEBAR_COOKIE, sidebarCookieOptions } from '#lib/notes/sidebar.ts';
import type { RequestHandler } from './$types';

/**
 * The sidebar's button before or without scripts: a form post that keeps the choice in the
 * cookie and goes back to the page. With scripts the page changes it in place.
 */
export const POST: RequestHandler = async ({ request, cookies, url }) => {
	const form = await request.formData();
	const state = form.get('collapsed') === '1' ? 'collapsed' : 'open';
	cookies.set(SIDEBAR_COOKIE, state, sidebarCookieOptions);
	redirect(303, backTo(form.get('back'), url, appPaths.notes));
};
