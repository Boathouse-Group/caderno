import { error, fail, redirect, type Cookies } from '@sveltejs/kit';
import { setError, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { ORIGIN } from '$app/env/private';
import { appPaths } from '#lib/paths.ts';
import { logger } from '#lib/server/logger.ts';
import { setupAdminSchema, setupCodeSchema } from '#lib/schemas/instance.ts';
import {
	instanceState,
	markSettingsSaved,
	setPendingAdmin,
	setupCodeMatches,
	setupRequired
} from '#lib/server/instance/setup.ts';
import { runningSettings, settingIsChosen } from '#lib/server/instance/settings.ts';
import {
	saveSettingsAction,
	settingsFormData,
	testEmailAction
} from '#lib/server/instance/settings-form.ts';
import { browserOrigin } from '#lib/server/instance/browser-origin.ts';
import { signInLinkFor } from '#lib/server/instance/sign-in-link.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Holds the setup code once entered. SameSite lax: other sites cannot post with it, and it
 * survives the redirect after the link from the log. It never leaves the address that set it.
 */
const COOKIE = 'setup_code';

function rememberCode(cookies: Cookies, url: URL, code: string): void {
	cookies.set(COOKIE, code, {
		path: '/setup',
		httpOnly: true,
		sameSite: 'lax',
		secure: url.protocol === 'https:',
		maxAge: 60 * 60 * 24
	});
}

async function requireCode(cookies: Cookies): Promise<void> {
	if (!(await setupRequired())) redirect(303, appPaths.login);
	if (!(await setupCodeMatches(cookies.get(COOKIE)))) error(403, 'setup_code_required');
}

export const load: PageServerLoad = async (event) => {
	const { url, cookies, locals } = event;
	if (!(await setupRequired())) redirect(303, locals.user ? appPaths.notes : appPaths.login);

	// The link printed in the log carries the code.
	const linked = url.searchParams.get('code');
	if (linked !== null && (await setupCodeMatches(linked))) {
		rememberCode(cookies, url, linked);
		redirect(303, '/setup');
	}

	const authorized = await setupCodeMatches(cookies.get(COOKIE));
	const state = await instanceState();
	const step = !authorized ? 'code' : state.settingsSavedAt ? 'account' : 'settings';
	const here = browserOrigin(event.request, url);
	const origin = new URL(ORIGIN).origin;

	return {
		step,
		linkRejected: linked !== null,
		// Arrived from the old address after the public address changed.
		moved: url.searchParams.has('moved'),
		codeForm: await superValidate(zod4(setupCodeSchema)),
		settings:
			step === 'settings'
				? await settingsFormData({
						// Suggest what the person typed in the browser until an address is saved.
						...(settingIsChosen('ORIGIN') ? {} : { origin: here }),
						// Nudge towards real email: personal-use mode must be a conscious choice.
						...(settingIsChosen('SMTP_HOST') ? {} : { mail: 'smtp' as const })
					})
				: null,
		account:
			step === 'account'
				? {
						form: await superValidate(zod4(setupAdminSchema)),
						origin,
						// The sign-in link and its cookie belong to the public address.
						atOrigin: here === origin,
						summary: runningSettings()
					}
				: null
	};
};

export const actions: Actions = {
	code: async ({ request, cookies, url }) => {
		if (!(await setupRequired())) redirect(303, appPaths.login);
		const form = await superValidate(request, zod4(setupCodeSchema));
		if (!form.valid) return fail(400, { codeForm: form });
		if (!(await setupCodeMatches(form.data.code))) {
			logger.warn('setup: wrong setup code entered');
			return setError(form, 'code', 'wrong_code');
		}
		rememberCode(cookies, url, form.data.code);
		redirect(303, '/setup');
	},

	settings: async ({ request, cookies }) => {
		await requireCode(cookies);
		const current = new URL(ORIGIN).host;
		const outcome = await saveSettingsAction(request, (origin) =>
			// The setup code never goes to another address: the cookie is not there, and the
			// wizard asks for the code again.
			new URL(origin).host === current ? '/setup' : `${origin}/setup?moved=1`
		);
		if (outcome.saved) await markSettingsSaved(true);
		if (outcome.saved && !outcome.changed) redirect(303, '/setup');
		return outcome.response;
	},

	testEmail: async ({ request, cookies }) => {
		await requireCode(cookies);
		return testEmailAction(request);
	},

	editSettings: async ({ cookies }) => {
		await requireCode(cookies);
		await markSettingsSaved(false);
		redirect(303, '/setup');
	},

	account: async ({ request, cookies }) => {
		await requireCode(cookies);
		const form = await superValidate(request, zod4(setupAdminSchema));
		if (!form.valid) return fail(400, { accountForm: form });
		await setPendingAdmin(form.data.email);
		// Signed in at once: the setup code proved who this is, and email may not work yet.
		const link = await signInLinkFor(
			{ email: form.data.email, name: form.data.name, callbackURL: '/setup/done' },
			request.headers
		);
		redirect(303, link);
	}
};
