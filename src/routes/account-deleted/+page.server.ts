import { redirect } from '@sveltejs/kit';
import { appPaths } from '#lib/paths.ts';
import type { PageServerLoad } from './$types';

/** The page after a person deleted their account in the settings. Signed in, it is not theirs. */
export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.user) redirect(303, appPaths.notes);
	return { emailFailed: url.searchParams.get('email') === 'failed' };
};
