import { legalPagesEnabled } from '#lib/server/legal/legal.ts';
import { analyticsId, postHogEnabled } from '#lib/server/posthog.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => {
	const user = locals.user;
	return {
		user: user ? { id: user.id, email: user.email, name: user.name } : null,
		/** Whether the footer links the privacy policy and the terms (the hosted service only). */
		legal: legalPagesEnabled(),
		/** The opaque id PostHog knows the signed-in person by, with PostHog on (decision 0097). */
		analyticsId: user && postHogEnabled ? analyticsId(user.id) : null
	};
};
