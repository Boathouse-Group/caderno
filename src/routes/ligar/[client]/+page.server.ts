import { error } from '@sveltejs/kit';
import { isGuideClient } from '#lib/onboarding/clients.ts';
import { guideContext } from '#lib/server/onboarding/guides.ts';
import type { PageServerLoad } from './$types';

/** How to connect one assistant, step by step. Public: also the landing page for that client. */
export const load: PageServerLoad = async ({ params, locals }) => {
	if (!isGuideClient(params.client)) error(404, 'not_found');
	return {
		client: params.client,
		guide: await guideContext(params.client === 'gemini-enterprise'),
		signedIn: Boolean(locals.user)
	};
};
