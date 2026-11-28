import { error, fail, redirect } from '@sveltejs/kit';
import { message, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { auth } from '#lib/server/auth.ts';
import { logger } from '#lib/server/logger.ts';
import { authorizeUrlFor, signedOAuthQuery } from '#lib/server/oauth-flow.ts';
import { isReviewAccount, reviewAccountEnabled } from '#lib/server/review-account.ts';
import { reviewLoginSchema } from '#lib/schemas/auth.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import { appPaths } from '#lib/paths.ts';
import type { Actions, PageServerLoad } from './$types';

/** Password sign-in for the directory reviewers' account. Not found while it is off. */
export const load: PageServerLoad = async ({ url, locals }) => {
	if (!reviewAccountEnabled) error(404);
	if (locals.user) {
		const oauth = await signedOAuthQuery(url);
		redirect(303, oauth ? authorizeUrlFor(oauth) : appPaths.notes);
	}
	return { form: await superValidate(zod4(reviewLoginSchema)) };
};

export const actions: Actions = {
	default: async ({ request, url, locals }) => {
		if (!reviewAccountEnabled) error(404);
		const form = await superValidate(request, zod4(reviewLoginSchema));
		if (!form.valid) return fail(400, { form });
		// Every attempt counts, per client and per account; past the account's limit it stays
		// locked for a while, so a password cannot be guessed (auth.api skips Better Auth's limiter).
		try {
			await enforce([
				['password_ip', locals.clientIp],
				['password_account', form.data.email.trim()]
			]);
		} catch (err) {
			if (err instanceof RateLimitError) return message(form, 'limited', { status: 429 });
			throw err;
		}
		if (!isReviewAccount(form.data.email)) return message(form, 'invalid', { status: 401 });
		try {
			await auth.api.signInEmail({
				body: { email: form.data.email, password: form.data.password },
				headers: request.headers
			});
		} catch (err) {
			logger.warn({ err }, 'review account sign-in refused');
			return message(form, 'invalid', { status: 401 });
		}
		const oauth = await signedOAuthQuery(url);
		redirect(303, oauth ? authorizeUrlFor(oauth) : appPaths.notes);
	}
};
