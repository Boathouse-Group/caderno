import { redirect } from '@sveltejs/kit';
import { INVITE_COOKIE } from '#lib/server/plans/plans.ts';
import { inviteLanding } from '#lib/server/site/invite.ts';
import { appPaths } from '#lib/paths.ts';
import type { PageServerLoad } from './$types';

/**
 * An invite link. The code is remembered for 30 days; if the visitor creates an
 * account, the inviter's invitation counts. People already signed in go to their notes.
 */
export const load: PageServerLoad = async ({ params, cookies, locals }) => {
	if (locals.user) redirect(303, appPaths.notes);
	const invite = await inviteLanding(params.code);
	if (invite) {
		cookies.set(INVITE_COOKIE, params.code, {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			maxAge: 30 * 24 * 3600
		});
	}
	return { valid: invite !== null, inviterName: invite?.inviterName ?? null };
};
