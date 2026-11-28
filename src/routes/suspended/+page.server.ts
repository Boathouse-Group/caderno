import { redirect } from '@sveltejs/kit';
import { SUPPORT_EMAIL } from '$app/env/private';
import { appPaths } from '#lib/paths.ts';
import type { PageServerLoad } from './$types';

/** What a suspended account sees instead of the site: a notice, the export and signing out. */
export const load: PageServerLoad = ({ locals, url }) => {
	if (!locals.user) redirect(303, appPaths.login);
	if (!locals.suspended) redirect(303, '/notes');
	return {
		supportEmail: SUPPORT_EMAIL ?? null,
		exportLimited: url.searchParams.get('export') === 'limited'
	};
};
