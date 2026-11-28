import { error, fail } from '@sveltejs/kit';
import { auth } from '#lib/server/auth.ts';
import { logger } from '#lib/server/logger.ts';
import { FRESH_SIGN_IN_MINUTES, isFreshSignIn } from '#lib/server/instance/fresh-sign-in.ts';
import { isInstanceAdmin } from '#lib/server/instance/setup.ts';
import { LINK_ONLY } from '#lib/server/instance/sign-in-link.ts';
import {
	saveSettingsAction,
	settingsFormData,
	testEmailAction
} from '#lib/server/instance/settings-form.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

async function requireAdmin({ locals }: Pick<RequestEvent, 'locals'>): Promise<void> {
	if (!locals.user || !(await isInstanceAdmin(locals.user.id))) error(404, 'not_found');
}

export const load: PageServerLoad = async (event) => {
	await requireAdmin(event);
	return {
		settings: await settingsFormData(),
		freshSignIn: isFreshSignIn(event.locals.session),
		freshMinutes: FRESH_SIGN_IN_MINUTES,
		email: event.locals.user!.email
	};
};

export const actions: Actions = {
	settings: async (event) => {
		await requireAdmin(event);
		// The email server and the sign-in provider control every account: a recent sign-in only.
		const outcome = await saveSettingsAction(
			event.request,
			(origin) => `${origin}/settings/instance`,
			isFreshSignIn(event.locals.session)
		);
		if (outcome.saved) logger.warn({ admin: event.locals.user!.id }, 'instance settings saved');
		return outcome.response;
	},
	testEmail: async (event) => {
		await requireAdmin(event);
		return testEmailAction(event.request);
	},
	/** Sends the admin a sign-in link back to this page: opening it is the recent sign-in. */
	signInAgain: async (event) => {
		await requireAdmin(event);
		const email = event.locals.user!.email;
		try {
			await enforce([
				['signin_ip', event.locals.clientIp],
				['signin_email', email]
			]);
			await auth.api.signInMagicLink({
				body: { email, callbackURL: '/settings/instance', metadata: LINK_ONLY },
				headers: event.request.headers
			});
		} catch (err) {
			if (err instanceof RateLimitError) return fail(429, { signInAgain: 'limited' as const });
			logger.error({ err }, 'sign-in link for the instance settings not sent');
			return fail(500, { signInAgain: 'error' as const });
		}
		return { signInAgain: 'sent' as const };
	}
};
