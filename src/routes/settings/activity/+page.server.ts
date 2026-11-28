import { error } from '@sveltejs/kit';
import { listActivity } from '#lib/server/notes/history.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) error(401, 'not_signed_in');
	return { activity: await listActivity(locals.user.id, 30) };
};
