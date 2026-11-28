import { fail, redirect } from '@sveltejs/kit';
import { message, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { auth, MARKETING_COOKIE } from '#lib/server/auth.ts';
import { logger } from '#lib/server/logger.ts';
import { authorizeUrlFor, clientInfo, signedOAuthQuery } from '#lib/server/oauth-flow.ts';
import { loginSchema } from '#lib/schemas/auth.ts';
import { appPaths } from '#lib/paths.ts';
import { reviewAccountEnabled } from '#lib/server/review-account.ts';
import { signupNotice } from '#lib/server/instance/signups.ts';
import { signInProvider } from '#lib/server/sign-in/provider.ts';
import { signInErrorKind } from '#lib/server/sign-in/errors.ts';
import { signInNext } from '#lib/server/sign-in/next.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals }) => {
	const oauth = await signedOAuthQuery(url);
	const next = signInNext(url);
	if (locals.user) {
		// Back from the magic link in the middle of connecting an assistant: resume the flow.
		redirect(303, oauth ? authorizeUrlFor(oauth) : (next ?? appPaths.notes));
	}
	const client = oauth ? await clientInfo(oauth.get('client_id')!) : null;
	return {
		form: await superValidate(zod4(loginSchema)),
		client,
		// Carries the OAuth query, so a reviewer connecting an assistant resumes the flow.
		reviewQuery: reviewAccountEnabled ? url.searchParams.toString() : null,
		/** Sign-ups closed: the hosted service opens soon, a self-hosted install is by invitation. */
		signupNotice: signupNotice(),
		provider: signInProvider ? { name: signInProvider.name } : null,
		// Where the provider button posts: the OAuth query travels with it.
		providerAction: `/login/provider${oauth ? `?${oauth.toString()}` : next ? `?${new URLSearchParams({ next })}` : ''}`,
		signInError: signInErrorKind(url.searchParams.get('error'))
	};
};

export const actions: Actions = {
	default: async ({ request, url, cookies, locals }) => {
		const form = await superValidate(request, zod4(loginSchema));
		if (!form.valid) return fail(400, { form });
		// Our own limits: the link is asked for through auth.api, which Better Auth's limiter
		// does not see. Per address, so nobody fills an inbox; per client, so nobody sends in bulk.
		try {
			await enforce([
				['signin_ip', locals.clientIp],
				['signin_email', form.data.email.trim()]
			]);
		} catch (err) {
			if (err instanceof RateLimitError) return message(form, { kind: 'limited' }, { status: 429 });
			throw err;
		}

		// Read when the account is created (the magic link may be opened a few minutes later).
		cookies.set(MARKETING_COOKIE, form.data.marketing ? '1' : '0', {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			maxAge: 3600
		});
		const oauth = await signedOAuthQuery(url);
		const callbackURL = oauth
			? `${appPaths.login}?${oauth.toString()}`
			: (signInNext(url) ?? appPaths.notes);
		try {
			await auth.api.signInMagicLink({
				body: { email: form.data.email, callbackURL, newUserCallbackURL: callbackURL },
				headers: request.headers
			});
		} catch (err) {
			logger.error({ err }, 'magic link request failed');
			return message(form, { kind: 'error' }, { status: 500 });
		}
		return message(form, { kind: 'sent', email: form.data.email });
	}
};
