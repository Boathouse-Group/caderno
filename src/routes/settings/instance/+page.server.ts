import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** The Instance tab is part of the Admin tab now; old links and sign-in links land there. */
export const load: PageServerLoad = () => {
	redirect(308, '/settings/admin');
};
