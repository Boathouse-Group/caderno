import { error, fail, redirect } from '@sveltejs/kit';
import { message, setError, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import {
	ConnectionGone,
	createApiToken,
	editConnection,
	InvalidScopeError,
	listConnections,
	RecentSignInRequired,
	revokeConnection
} from '#lib/server/connections.ts';
import {
	confirmCodeAction,
	recentSignInState,
	sendCodeAction
} from '#lib/server/admin/recent-sign-in.ts';
import { isFreshSignIn } from '#lib/server/instance/fresh-sign-in.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { sendFlowEmail } from '#lib/server/emails/engine.ts';
import { LimitError } from '#lib/server/plans/plans.ts';
import {
	hiddenShareChoices,
	listFolders,
	recentNotes,
	scopeChoices
} from '#lib/server/notes/workspace.ts';
import {
	apiTokenSchema,
	clientIdSchema,
	connectionEditSchema,
	connectionIdSchema,
	manualClientSchema
} from '#lib/schemas/auth.ts';
import {
	createManualClient,
	deleteManualClient,
	listManualClients,
	ManualClientError,
	rotateManualClientSecret,
	type ClientSheet
} from '#lib/server/oauth-clients/manual.ts';
import { redirectLines } from '#lib/oauth-clients.ts';
import { guideContext } from '#lib/server/onboarding/guides.ts';
import type { Actions, PageServerLoad } from './$types';

export type TokenMessage =
	| { kind: 'created'; token: string; name: string }
	| { kind: 'limit'; limit: string; max: number }
	| { kind: 'reauth' };

/**
 * What the manual-client actions answer: the values to copy (once), or why nothing happened;
 * `reauth` when creating one, or a new secret, needs a recent sign-in and there is none.
 */
export type ClientMessage =
	| { kind: 'sheet'; name: string; rotated: boolean; sheet: ClientSheet }
	| { kind: 'reauth' }
	| { kind: 'deleted'; name: string }
	| { kind: 'limit' }
	| { kind: 'not_found' }
	| { kind: 'failed' };

/** Why an edit changed nothing; `reauth` when it adds access and the sign-in is not recent. */
export interface EditOutcome {
	edit: { id: string; error?: 'invalid' | 'folders' | 'gone' };
	reauth?: boolean;
}

export const load: PageServerLoad = async ({ locals, request }) => {
	if (!locals.user) error(401, 'not_signed_in');
	const scope = siteScope(locals.user.id);
	const [connections, folders, recent, clients, guide, signIn] = await Promise.all([
		listConnections(locals.user.id),
		listFolders(scope),
		recentNotes(scope, 500),
		listManualClients(request.headers),
		// Every guide, Gemini Enterprise's included: the choice is read in the page, not here.
		guideContext(true),
		recentSignInState(locals)
	]);
	const tokenForm = await superValidate(
		{ name: '', access: 'read', folders: 'all', folderIds: [] },
		zod4(apiTokenSchema),
		{ errors: false }
	);
	const clientForm = await superValidate(
		{ name: '', redirectUris: '', authMethod: 'client_secret_basic' },
		zod4(manualClientSchema),
		{ errors: false }
	);
	return {
		connections,
		folders: scopeChoices(folders, recent),
		/** Offered only to a connection that was given them. */
		hiddenShares: hiddenShareChoices(folders, recent),
		tokenForm,
		clients,
		clientForm,
		connectorUrl: guide.connectorUrl,
		guide,
		signIn
	};
};

/** The client named in a rotate or delete form, if it is one of the person's own. */
async function ownClient(request: Request) {
	const headers = request.headers;
	const parsed = clientIdSchema.safeParse(Object.fromEntries(await request.formData()));
	if (!parsed.success) return null;
	const found = (await listManualClients(headers)).find((c) => c.clientId === parsed.data.clientId);
	return found ?? null;
}

/** What a rotate or delete answers when Better Auth refused: gone, or a refusal to retry. */
function clientRefused(err: ManualClientError) {
	return err.code === 'not_found'
		? fail(404, { clientAction: { kind: 'not_found' } satisfies ClientMessage })
		: fail(400, { clientAction: { kind: 'failed' } satisfies ClientMessage });
}
const clientGone = () => clientRefused(new ManualClientError('not_found'));

export const actions: Actions = {
	revoke: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(connectionIdSchema));
		if (!form.valid) return fail(400, { form });
		const revoked = (await listConnections(locals.user.id)).find((c) => c.id === form.data.id);
		await revokeConnection(locals.user.id, form.data.id);
		if (revoked?.status === 'active') {
			await sendFlowEmail(locals.user.id, 'E4', {
				key: `E4:${revoked.id}`,
				params: { name: revoked.name }
			});
		}
		return { form };
	},

	/**
	 * New access and folders for a connection or token, in place. Adding access needs a recent
	 * sign-in (the window on the page); removing it does not.
	 */
	edit: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const body = await request.formData();
		const posted = body.get('id');
		const id = typeof posted === 'string' ? posted : '';
		const input = connectionEditSchema.safeParse({
			...Object.fromEntries(body),
			folderIds: body.getAll('folderIds')
		});
		if (!input.success) return fail(400, { edit: { id, error: 'invalid' } } satisfies EditOutcome);
		try {
			await editConnection({
				userId: locals.user.id,
				connectionId: input.data.id,
				access: input.data.access,
				folderIds: input.data.folders === 'all' ? 'all' : input.data.folderIds,
				recentSignIn: isFreshSignIn(locals.session)
			});
		} catch (err) {
			if (err instanceof RecentSignInRequired) {
				return fail(403, { edit: { id }, reauth: true } satisfies EditOutcome);
			}
			if (err instanceof InvalidScopeError) {
				return fail(400, { edit: { id, error: 'folders' } } satisfies EditOutcome);
			}
			if (err instanceof ConnectionGone) {
				return fail(404, { edit: { id, error: 'gone' } } satisfies EditOutcome);
			}
			throw err;
		}
		redirect(303, `/settings/connections?saved=${input.data.id}#connection-${input.data.id}`);
	},

	/** The recent sign-in's two steps, for an edit that adds access. */
	sendCode: (event) => sendCodeAction(event, 'connections'),
	confirmCode: (event) => confirmCodeAction(event),

	createToken: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(apiTokenSchema));
		if (!form.valid) return fail(400, { form });
		// A new token is new access: it needs a recent sign-in.
		if (!isFreshSignIn(locals.session)) {
			return message<TokenMessage>(form, { kind: 'reauth' }, { status: 403 });
		}
		try {
			const { token } = await createApiToken({
				userId: locals.user.id,
				name: form.data.name,
				access: form.data.access,
				folderIds: form.data.folders === 'all' ? 'all' : form.data.folderIds
			});
			return message<TokenMessage>(form, { kind: 'created', token, name: form.data.name });
		} catch (err) {
			if (err instanceof InvalidScopeError) return setError(form, 'folderIds._errors', err.message);
			if (err instanceof LimitError) {
				return message(form, { kind: 'limit', limit: err.limit, max: err.max }, { status: 403 });
			}
			throw err;
		}
	},

	createClient: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const headers = new Headers(request.headers);
		const form = await superValidate(request, zod4(manualClientSchema));
		if (!form.valid) return fail(400, { form });
		// A new client is new access: it needs a recent sign-in.
		if (!isFreshSignIn(locals.session)) {
			return message<ClientMessage>(form, { kind: 'reauth' }, { status: 403 });
		}
		try {
			const sheet = await createManualClient(headers, {
				userId: locals.user.id,
				name: form.data.name,
				redirectUris: redirectLines(form.data.redirectUris),
				authMethod: form.data.authMethod
			});
			return message<ClientMessage>(form, {
				kind: 'sheet',
				name: form.data.name,
				rotated: false,
				sheet
			});
		} catch (err) {
			if (err instanceof ManualClientError && err.code === 'redirect_uri') {
				return setError(form, 'redirectUris', 'refused');
			}
			if (err instanceof ManualClientError && err.code === 'limit') {
				return message<ClientMessage>(form, { kind: 'limit' }, { status: 403 });
			}
			if (err instanceof ManualClientError && err.code === 'failed') {
				return message<ClientMessage>(form, { kind: 'failed' }, { status: 400 });
			}
			throw err;
		}
	},

	rotateClient: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		// A new secret lets whoever holds it sign in through the client: it needs a recent sign-in.
		if (!isFreshSignIn(locals.session)) {
			return fail(403, { clientAction: { kind: 'reauth' } satisfies ClientMessage, reauth: true });
		}
		const client = await ownClient(request);
		if (!client) return clientGone();
		try {
			const sheet = await rotateManualClientSecret(request.headers, client.clientId);
			const clientAction: ClientMessage = {
				kind: 'sheet',
				name: client.name,
				rotated: true,
				sheet
			};
			return { clientAction };
		} catch (err) {
			if (err instanceof ManualClientError) return clientRefused(err);
			throw err;
		}
	},

	deleteClient: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const client = await ownClient(request);
		if (!client) return clientGone();
		try {
			await deleteManualClient(request.headers, client.clientId);
			const clientAction: ClientMessage = { kind: 'deleted', name: client.name };
			return { clientAction };
		} catch (err) {
			if (err instanceof ManualClientError) return clientRefused(err);
			throw err;
		}
	}
};
