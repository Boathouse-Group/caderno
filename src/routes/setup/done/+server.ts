import { redirect } from '@sveltejs/kit';
import { appPaths } from '#lib/paths.ts';
import { completeSetup } from '#lib/server/instance/setup.ts';
import type { RequestHandler } from './$types';

/** Where the setup wizard's sign-in link lands: the new account becomes the admin. */
export const GET: RequestHandler = async ({ locals, cookies }) => {
	if (!locals.user) redirect(303, '/setup');
	if (await completeSetup(locals.user)) cookies.delete('setup_code', { path: '/setup' });
	redirect(303, appPaths.notes);
};
