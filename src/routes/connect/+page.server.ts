import { error, fail, redirect, type ActionFailure, type RequestEvent } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { message, setError, superValidate } from 'sveltekit-superforms/server';
import { LimitError } from '#lib/server/plans/plans.ts';
import { zod4 } from 'sveltekit-superforms/adapters';
import { auth } from '#lib/server/auth.ts';
import {
	connectionsOfSameApp,
	createPendingOAuthConnection,
	discardPendingConnection,
	InvalidScopeError,
	revokeConnections
} from '#lib/server/connections.ts';
import { RECENT_SIGN_IN_REQUIRED } from '#lib/recent-sign-in.ts';
import { logger } from '#lib/server/logger.ts';
import { carriedChoices } from '#lib/server/connect-choices.ts';
import { clientInfo, restartExpiredOAuthQuery, signedOAuthQuery } from '#lib/server/oauth-flow.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { listFolders, recentNotes, scopeChoices } from '#lib/server/notes/workspace.ts';
import { connectSchema } from '#lib/schemas/auth.ts';
import { appPaths } from '#lib/paths.ts';
import {
	confirmCodeAction,
	recentSignInState,
	sendCodeAction,
	type RecentAnswer
} from '#lib/server/admin/recent-sign-in.ts';
import { isFreshSignIn } from '#lib/server/instance/fresh-sign-in.ts';
import type { Actions, PageServerLoad } from './$types';

/** What "Allow" answers when it made nothing: the plan's limit, or no recent sign-in. */
export type ConnectMessage = { kind: 'limit'; limit: string; max: number } | { kind: 'reauth' };

/**
 * Where an assistant's authorization is turned into a connection: the user names it
 * and picks its access and folders. Better Auth sends the user here after sign-in
 * (postLogin page) with a signed copy of the authorization request.
 */
export const load: PageServerLoad = async ({ url, locals }) => {
	const query = await signedOAuthQuery(url);
	if (!query) return restartOrFail(url);
	if (!locals.user) redirect(303, `${appPaths.login}?${query.toString()}`);

	const client = await clientInfo(query.get('client_id')!);
	const scope = siteScope(locals.user.id);
	const [all, recent] = await Promise.all([listFolders(scope), recentNotes(scope, 500)]);
	const folders = scopeChoices(all, recent);
	const form = await superValidate(
		{
			name: client.name.slice(0, 60),
			access: 'write',
			folders: 'all',
			folderIds: [],
			replace: true
		},
		zod4(connectSchema),
		{ errors: false }
	);
	// Shown on the page: a dynamically registered client can pick any name, the address it returns to is harder to fake.
	const returnHost = new URL(query.get('redirect_uri')!).host;
	const [sameApp, signIn] = await Promise.all([
		connectionsOfSameApp(locals.user.id, client.clientId),
		// Allowing needs a recent sign-in: the window on the page asks for it.
		recentSignInState(locals)
	]);
	return { form, client, folders, returnHost, sameApp, signIn };
};

/**
 * The signed request is missing or wrong, or it expired (it lives 10 minutes, the code's
 * round trip included): an expired one that we signed starts the authorization again from its
 * own client, address, scope, state and challenge, and a person with a session comes straight
 * back here with a new one.
 */
async function restartOrFail(url: URL): Promise<never> {
	const restart = await restartExpiredOAuthQuery(url);
	if (restart) redirect(303, restart);
	error(400, 'invalid_oauth_request');
}

/**
 * The connect form's choices come back with each code step, so without JavaScript the page
 * shows what was chosen once the sign-in is confirmed.
 */
async function withChoices(
	event: RequestEvent,
	step: (event: RequestEvent) => Promise<StepAnswer>
) {
	// The step reads the posted body, so the choices are read from a copy.
	const posted = event.request.clone();
	const answered = await step(event);
	const query = await signedOAuthQuery(event.url);
	const client = query ? await clientInfo(query.get('client_id')!) : null;
	const form = await carriedChoices(posted, client?.name ?? '');
	return 'recent' in answered
		? { ...answered, form }
		: fail(answered.status, { ...answered.data, form });
}

/** What the recent sign-in's steps answer: a result, or a failure with its status. */
type StepAnswer = { recent: RecentAnswer } | ActionFailure<{ recent: RecentAnswer }>;

function resultUrl(result: unknown): string | null {
	const r = result as { url?: unknown } | null;
	return r && typeof r.url === 'string' ? r.url : null;
}

export const actions: Actions = {
	allow: async ({ request, url, locals }) => {
		if (!locals.user || !locals.session) error(401, 'not_signed_in');
		const query = await signedOAuthQuery(url);
		if (!query) return restartOrFail(url);
		const form = await superValidate(request, zod4(connectSchema));
		if (!form.valid) return fail(400, { form });
		// An assistant's access is new access: it needs a recent sign-in, and nothing is made
		// without one. The same form posts again after the window, with what was chosen.
		if (!isFreshSignIn(locals.session)) {
			return message<ConnectMessage>(form, { kind: 'reauth' }, { status: 403 });
		}

		const sameName = (await connectionsOfSameApp(locals.user.id, query.get('client_id')!)).filter(
			(c) => c.name.trim().toLowerCase() === form.data.name.trim().toLowerCase()
		);
		let pending: { id: string };
		try {
			pending = await createPendingOAuthConnection({
				userId: locals.user.id,
				sessionId: locals.session.id,
				clientId: query.get('client_id')!,
				name: form.data.name,
				access: form.data.access,
				folderIds: form.data.folders === 'all' ? 'all' : form.data.folderIds,
				replaceIds: form.data.replace ? sameName.map((c) => c.id) : []
			});
		} catch (err) {
			if (err instanceof InvalidScopeError) return setError(form, 'folderIds._errors', err.message);
			if (err instanceof LimitError) {
				return message<ConnectMessage>(
					form,
					{ kind: 'limit', limit: err.limit, max: err.max },
					{ status: 403 }
				);
			}
			throw err;
		}

		let next: string | null;
		try {
			const continued = await auth.api.oauth2Continue({
				body: { postLogin: true, oauth_query: query.toString() },
				headers: request.headers
			});
			next = resultUrl(continued);
			// The scope was chosen above, so the consent step is answered right away.
			if (next && new URL(next, url).pathname === appPaths.connect) {
				const consented = await auth.api.oauth2Consent({
					body: { accept: true, oauth_query: new URL(next, url).searchParams.toString() },
					headers: request.headers
				});
				next = resultUrl(consented);
			}
		} catch (err) {
			// The sign-in turned old between the check above and Better Auth's own check of the
			// consent: the same window as above, and the connection that no client got goes.
			if (err instanceof APIError && err.body?.code === RECENT_SIGN_IN_REQUIRED) {
				await discardPendingConnection(locals.user.id, pending.id);
				return message<ConnectMessage>(form, { kind: 'reauth' }, { status: 403 });
			}
			logger.error({ err }, 'oauth continue failed');
			error(400, 'oauth_flow_failed');
		}
		if (!next) error(500, 'oauth_flow_failed');
		// The new connection exists and its client has its code: only now does the one it replaces go.
		// A refused or failed "Allow" above leaves the old connection working.
		if (form.data.replace)
			await revokeConnections(
				locals.user.id,
				sameName.map((c) => c.id)
			);
		// The authorization server already checked this against the client's registered redirect URIs.
		redirect(303, next, { external: true });
	},

	/** "Cancel" gives nothing, so it never needs a recent sign-in; an expired request stays an error. */
	deny: async ({ request, url, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const query = await signedOAuthQuery(url);
		if (!query) error(400, 'invalid_oauth_request');
		const denied = await auth.api.oauth2Consent({
			body: { accept: false, oauth_query: query.toString() },
			headers: request.headers
		});
		redirect(303, resultUrl(denied) ?? appPaths.notes, { external: true });
	},

	/** The recent sign-in's two steps, for "Allow". The page's signed query stays in the address. */
	sendCode: (event) => withChoices(event, (e) => sendCodeAction(e, 'connect')),
	confirmCode: (event) => withChoices(event, confirmCodeAction)
};
