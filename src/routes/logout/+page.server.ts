import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { auth } from '#lib/server/auth.ts';
import { logger } from '#lib/server/logger.ts';
import type { Actions, PageServerLoad } from './$types';

/** Signing out only happens through the form action. */
export const load: PageServerLoad = () => {
	redirect(303, resolve('/'));
};

export const actions: Actions = {
	default: async ({ request }) => {
		try {
			await auth.api.signOut({ headers: request.headers });
		} catch (err) {
			logger.warn({ err }, 'sign out failed');
		}
		redirect(303, resolve('/'));
	}
};
