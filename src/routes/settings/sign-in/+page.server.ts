import { error, fail } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { APIError } from 'better-auth/api';
import { auth } from '#lib/server/auth.ts';
import { RECENT_SIGN_IN_REQUIRED } from '#lib/recent-sign-in.ts';
import {
	confirmCodeAction,
	recentSignInState,
	sendCodeAction
} from '#lib/server/admin/recent-sign-in.ts';
import { isFreshSignIn } from '#lib/server/instance/fresh-sign-in.ts';
import { logger } from '#lib/server/logger.ts';
import { endOtherSessions } from '#lib/server/sign-in/sessions.ts';
import { passkeyIdSchema, passkeyNameSchema } from '#lib/schemas/settings.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, request }) => {
	if (!locals.user) error(401, 'not_signed_in');
	const passkeys = await auth.api.listPasskeys({ headers: request.headers });
	return {
		// The name is checked in the browser: the passkey is made there, by WebAuthn.
		addForm: await superValidate(zod4(passkeyNameSchema)),
		passkeys: passkeys
			.map((p) => ({ id: p.id, name: p.name ?? '', createdAt: p.createdAt }))
			.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0)),
		// Adding a passkey and ending other sessions need a recent sign-in: the window asks for it.
		signIn: await recentSignInState(locals)
	};
};

export const actions: Actions = {
	remove: async ({ locals, request }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(passkeyIdSchema));
		if (!form.valid) return fail(400, { form });
		try {
			// Better Auth deletes only a passkey of the signed-in person.
			await auth.api.deletePasskey({ body: { id: form.data.id }, headers: request.headers });
		} catch (err) {
			logger.warn({ err }, 'passkey not removed');
			return fail(404, { form, removeFailed: true });
		}
		return { form };
	},

	/** Ends every other session of the account; this one stays. Needs a recent sign-in. */
	endOtherSessions: async ({ locals, request }) => {
		if (!locals.user || !locals.session) error(401, 'not_signed_in');
		if (!isFreshSignIn(locals.session)) return fail(403, { reauth: true });
		try {
			const ended = await endOtherSessions(request.headers, locals.session);
			return { sessionsEnded: ended };
		} catch (err) {
			// The sign-in can age past the limit between the check above and Better Auth's own.
			if (err instanceof APIError && err.body?.code === RECENT_SIGN_IN_REQUIRED) {
				return fail(403, { reauth: true });
			}
			throw err;
		}
	},

	/** The recent sign-in's two steps, for adding a passkey and ending other sessions. */
	sendCode: (event) => sendCodeAction(event, 'sign-in'),
	confirmCode: (event) => confirmCodeAction(event)
};
