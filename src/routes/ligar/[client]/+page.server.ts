import { error, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { isGuideClient, renamedGuide } from '#lib/onboarding/clients.ts';
import { guideContext } from '#lib/server/onboarding/guides.ts';
import type { PageServerLoad } from './$types';

/** How to connect one assistant, step by step. Public: also the landing page for that client. */
export const load: PageServerLoad = async ({ params, locals, url }) => {
	// A guide that was renamed keeps its old address, as a permanent redirect with its query. The
	// location is an absolute path: `resolve` gives a relative one in the build, which a trailing
	// slash on the old address would send to the wrong place.
	const renamed = renamedGuide(params.client);
	if (renamed) {
		const to = new URL(resolve('/ligar/[client]', { client: renamed }), url).pathname;
		redirect(308, `${to}${url.search}`);
	}
	if (!isGuideClient(params.client)) error(404, 'not_found');
	return {
		client: params.client,
		guide: await guideContext(params.client === 'gemini-enterprise'),
		signedIn: Boolean(locals.user)
	};
};
