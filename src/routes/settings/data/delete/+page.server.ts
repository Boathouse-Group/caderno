import { error, fail, redirect } from '@sveltejs/kit';
import { getLocale } from '#lib/paraglide/runtime.js';
import { ownDeletionSchema } from '#lib/schemas/settings.ts';
import {
	deleteOwnAccount,
	OwnDeletionRefused,
	ownDeletionPreview,
	sendAccountDeletedEmail,
	type OwnDeletionRefusal
} from '#lib/server/account/deletion.ts';
import {
	confirmCodeAction,
	recentSignInState,
	sendCodeAction
} from '#lib/server/admin/recent-sign-in.ts';
import { auth } from '#lib/server/auth.ts';
import { isFreshSignIn } from '#lib/server/instance/fresh-sign-in.ts';
import { legalPagesEnabled } from '#lib/server/legal/legal.ts';
import { logger } from '#lib/server/logger.ts';
import { postHogEnabled } from '#lib/server/posthog.ts';
import { teamsEnabled } from '#lib/server/teams/teams.ts';
import type { Actions, PageServerLoad } from './$types';

export type { RecentAnswer } from '#lib/server/admin/recent-sign-in.ts';

/** What the deletion answers when nothing was deleted. */
export interface DeletionOutcome {
	/** The sign-in is not recent: the window, or the steps on the page without scripts. */
	reauth?: boolean;
	error?: 'email_mismatch';
	/** Every case that stops the deletion. */
	refused?: OwnDeletionRefusal[];
	/** Without scripts, the second question comes back as a step of the page. */
	confirm?: { email: string };
}

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) error(401, 'not_signed_in');
	const [preview, recent] = await Promise.all([
		ownDeletionPreview(locals.user),
		recentSignInState(locals)
	]);
	return {
		...recent,
		preview,
		// What stays depends on what this install runs: teams, analytics, and the hosted
		// service's email provider and backups, which its privacy policy describes.
		stays: {
			teams: teamsEnabled(),
			analytics: postHogEnabled,
			hosted: legalPagesEnabled()
		}
	};
};

export const actions: Actions = {
	/** The recent sign-in, step one: a code by email to the signed-in person. */
	sendCode: (event) => sendCodeAction(event, 'delete'),
	/** Step two: the typed code signs in again. */
	confirmCode: (event) => confirmCodeAction(event),

	/**
	 * Deletes the account: a recent sign-in, the account's email typed, then the second
	 * question. The session ends, the email confirms it, and the goodbye page follows.
	 */
	deleteAccount: async ({ locals, request }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const person = { id: locals.user.id, email: locals.user.email };
		if (!isFreshSignIn(locals.session)) return fail(403, { reauth: true } as DeletionOutcome);
		const input = ownDeletionSchema.safeParse(Object.fromEntries(await request.formData()));
		if (!input.success) return fail(400, { error: 'email_mismatch' } as DeletionOutcome);
		if (input.data.email.toLowerCase() !== person.email.toLowerCase()) {
			return fail(400, { error: 'email_mismatch' } as DeletionOutcome);
		}
		if (input.data.confirmed !== 'yes') {
			return { confirm: { email: person.email } } as DeletionOutcome;
		}
		// The account is gone when a second post of the same form finds it deleted after the lock.
		let alreadyGone = false;
		try {
			await deleteOwnAccount(person, input.data.email);
		} catch (err) {
			if (!(err instanceof OwnDeletionRefused)) throw err;
			if (err.code === 'email_mismatch') {
				return fail(400, { error: 'email_mismatch' } as DeletionOutcome);
			}
			if (err.code !== 'not_found') {
				const refused: OwnDeletionRefusal[] =
					err.refusals.length > 0 ? err.refusals : ['ambiguous'];
				return fail(409, { refused } as DeletionOutcome);
			}
			alreadyGone = true;
		}
		if (!alreadyGone) logger.info('account deleted by its owner');
		// The session's row went with the account; this clears its cookie.
		try {
			await auth.api.signOut({ headers: request.headers });
		} catch (err) {
			logger.warn({ err }, 'sign out after the deletion failed');
		}
		// The post that deleted it sends the email and has its own goodbye.
		if (alreadyGone) redirect(303, '/account-deleted');
		const sent = await sendAccountDeletedEmail(person.email, getLocale() === 'en' ? 'en' : 'pt-pt');
		redirect(303, sent ? '/account-deleted' : '/account-deleted?email=failed');
	}
};
