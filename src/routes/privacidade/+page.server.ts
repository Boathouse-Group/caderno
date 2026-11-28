import { error } from '@sveltejs/kit';
import { getLocale } from '#lib/paraglide/runtime.js';
import { legalPage, legalPagesEnabled } from '#lib/server/legal/legal.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	if (!legalPagesEnabled()) error(404);
	return legalPage('legal/privacy', getLocale());
};
