import { error, redirect } from '@sveltejs/kit';
import { auth } from '#lib/server/auth.ts';
import { logger } from '#lib/server/logger.ts';
import { signedOAuthQuery } from '#lib/server/oauth-flow.ts';
import { signInNext } from '#lib/server/sign-in/next.ts';
import { signInProvider } from '#lib/server/sign-in/provider.ts';
import { appPaths } from '#lib/paths.ts';
import type { RequestHandler } from './$types';

/**
 * Starts the sign-in with the configured provider. The sign-in page posts here with the
 * signed authorization request of an assistant, if any, so the provider brings the person
 * back to the sign-in page, which resumes it as after a magic link.
 */
export const POST: RequestHandler = async ({ url, request }) => {
	if (!signInProvider) error(404, 'not_found');
	const oauth = await signedOAuthQuery(url);
	const back = oauth ? `${appPaths.login}?${oauth.toString()}` : appPaths.login;
	const callbackURL = oauth ? back : (signInNext(url) ?? appPaths.notes);
	let target: string | undefined;
	try {
		const started = await auth.api.signInSocial({
			body: {
				provider: signInProvider.id,
				callbackURL,
				newUserCallbackURL: callbackURL,
				// Refusals come back to the sign-in page, which explains them.
				errorCallbackURL: back,
				disableRedirect: true
			},
			headers: request.headers
		});
		target = started.url;
	} catch (err) {
		logger.error({ err }, 'provider sign-in could not start');
	}
	if (!target) redirect(303, `${back}${oauth ? '&' : '?'}error=provider_unavailable`);
	// The provider's authorization endpoint, from its discovery document: never user input.
	redirect(303, target, { external: true });
};
