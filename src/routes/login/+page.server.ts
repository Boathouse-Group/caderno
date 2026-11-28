import { fail, redirect } from '@sveltejs/kit';
import { message, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { auth, MARKETING_COOKIE } from '#lib/server/auth.ts';
import { logger } from '#lib/server/logger.ts';
import { authorizeUrlFor, clientInfo, signedOAuthQuery } from '#lib/server/oauth-flow.ts';
import { loginSchema, normalizeSignInCode, signInCodeSchema } from '#lib/schemas/auth.ts';
import { appPaths } from '#lib/paths.ts';
import { reviewAccountEnabled } from '#lib/server/review-account.ts';
import { signupNotice } from '#lib/server/instance/signups.ts';
import { signInProvider } from '#lib/server/sign-in/provider.ts';
import { signInErrorKind } from '#lib/server/sign-in/errors.ts';
import { signInNext } from '#lib/server/sign-in/next.ts';
import { codeFailure } from '#lib/server/sign-in/code.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** The id of the code form, so the page tells it from the email form. */
const CODE_FORM = 'sign-in-code';

/** What travels with every step of the sign-in: an assistant's authorization, or a page to go to. */
async function carried(url: URL): Promise<URLSearchParams> {
	const oauth = await signedOAuthQuery(url);
	if (oauth) return oauth;
	const next = signInNext(url);
	return new URLSearchParams(next ? { next } : {});
}

export const load: PageServerLoad = async ({ url, locals }) => {
	const oauth = await signedOAuthQuery(url);
	const next = signInNext(url);
	if (locals.user) {
		// Back from the magic link in the middle of connecting an assistant: resume the flow.
		redirect(303, oauth ? authorizeUrlFor(oauth) : (next ?? appPaths.notes));
	}
	const client = oauth ? await clientInfo(oauth.get('client_id')!) : null;
	const query = await carried(url);
	return {
		form: await superValidate(zod4(loginSchema)),
		codeForm: await superValidate(zod4(signInCodeSchema), { id: CODE_FORM }),
		client,
		// Carries the OAuth query, so a reviewer connecting an assistant resumes the flow.
		reviewQuery: reviewAccountEnabled ? url.searchParams.toString() : null,
		/** Sign-ups closed: the hosted service opens soon, a self-hosted install is by invitation. */
		signupNotice: await signupNotice(),
		provider: signInProvider ? { name: signInProvider.name } : null,
		// Where the provider button posts: the OAuth query travels with it.
		providerAction: `/login/provider${query.size ? `?${query.toString()}` : ''}`,
		/** The query of a fresh sign-in page, for the way back from the code to the email. */
		query: [...query.entries()],
		signInError: signInErrorKind(url.searchParams.get('error'))
	};
};

/** The code step for an address: its form, with the address filled in and no errors. */
function codeStepFor(email: string) {
	return superValidate({ email }, zod4(signInCodeSchema), { id: CODE_FORM, errors: false });
}

/**
 * Step one: an email with a code and a link, to an address that may sign in. The answer is the
 * same for every address: the email goes out in the background, and a failure to send it is
 * only logged.
 */
async function requestEmail({ request, url, cookies, locals }: RequestEvent, data: FormData) {
	const form = await superValidate(data, zod4(loginSchema));
	if (!form.valid) return fail(400, { form });
	/**
	 * A refusal or a failure. From "Send me a new code" the code form comes back too, so a page
	 * without scripts still shows the field: the code sent before keeps working.
	 */
	const refused = async (kind: 'limited' | 'error', status: 429 | 500) => {
		if (!form.data.resend) return message(form, { kind }, { status });
		form.message = { kind };
		return fail(status, { form, codeForm: await codeStepFor(form.data.email) });
	};
	// Our own limits: the email is asked for through auth.api, which Better Auth's limiter
	// does not see. Per address, so nobody fills an inbox; per client, so nobody sends in bulk.
	try {
		await enforce([
			['signin_ip', locals.clientIp],
			['signin_email', form.data.email.trim()]
		]);
	} catch (err) {
		if (err instanceof RateLimitError) return refused('limited', 429);
		throw err;
	}

	// Read when the account is created (the code or the link may be used a few minutes later).
	if (!form.data.resend) {
		cookies.set(MARKETING_COOKIE, form.data.marketing ? '1' : '0', {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			maxAge: 3600
		});
	}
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
		logger.error({ err }, 'sign-in email request failed');
		return refused('error', 500);
	}
	// The code step, for the address the email went to (or would have gone to).
	const codeForm = await codeStepFor(form.data.email);
	form.message = { kind: 'sent', email: form.data.email, again: form.data.resend };
	return { form, codeForm };
}

/** Step two: the code from the email signs in, then the flow goes on as after the link. */
async function verifyCode({ request, url, locals }: RequestEvent, data: FormData) {
	const codeForm = await superValidate(data, zod4(signInCodeSchema), { id: CODE_FORM });
	if (!codeForm.valid) return fail(400, { codeForm });
	const email = codeForm.data.email.trim().toLowerCase();
	// auth.api skips Better Auth's limiter: every try counts here, per client and per address.
	try {
		await enforce([
			['signin_code_ip', locals.clientIp],
			['signin_code_email', email]
		]);
	} catch (err) {
		if (err instanceof RateLimitError) {
			return message(codeForm, { kind: 'limited' }, { status: 429 });
		}
		throw err;
	}
	try {
		await auth.api.signInEmailOTP({
			body: { email, otp: normalizeSignInCode(codeForm.data.code) },
			headers: request.headers
		});
	} catch (err) {
		const kind = await codeFailure(err, email);
		if (!kind) logger.error({ err }, 'sign-in by code failed');
		codeForm.data.code = '';
		return message(
			codeForm,
			{ kind: kind ?? 'failed' },
			{ status: kind === 'closed' ? 403 : kind ? 400 : 500 }
		);
	}
	const oauth = await signedOAuthQuery(url);
	redirect(303, oauth ? authorizeUrlFor(oauth) : (signInNext(url) ?? appPaths.notes));
}

export const actions: Actions = {
	// One action for both steps, so each form posts to this very address with its query (an
	// assistant's authorization, or the page to go to): the code form is the one with a code.
	default: async (event) => {
		const data = await event.request.formData();
		return data.has('code') ? verifyCode(event, data) : requestEmail(event, data);
	}
};
