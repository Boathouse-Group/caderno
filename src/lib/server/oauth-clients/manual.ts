import { APIError } from 'better-auth/api';
import { auth, mcpResource } from '#lib/server/auth.ts';
import { revokeConnectionsOfClient } from '#lib/server/connections.ts';
import type { ClientAuthMethod } from '#lib/oauth-clients.ts';
import { countOwnClients, MANUAL_CLIENTS_MAX } from './policy';

/**
 * Manual OAuth clients: created by a person in the settings for assistants that cannot
 * register themselves (Gemini Enterprise, or a client ID and secret typed into a form).
 * Better Auth creates, hashes, rotates and deletes them and checks that the client belongs
 * to the person; these functions only shape its answers for the settings page.
 */

/** The scopes a manual client asks for, as the form of an assistant wants them. */
export const MANUAL_CLIENT_SCOPES = ['openid', 'profile', 'email', 'offline_access'];

export interface ManualClient {
	clientId: string;
	name: string;
	redirectUris: string[];
	authMethod: ClientAuthMethod;
	createdAt: Date | null;
}

/** Everything an assistant's form asks for. Shown once: the secret is stored only hashed. */
export interface ClientSheet {
	clientId: string;
	clientSecret: string;
	authorizationUrl: string;
	tokenUrl: string;
	scopes: string;
	resource: string;
	authMethod: ClientAuthMethod;
}

export class ManualClientError extends Error {
	constructor(readonly code: 'limit' | 'redirect_uri' | 'not_found' | 'failed') {
		super(code);
	}
}

interface OAuthClientShape {
	client_id: string;
	client_secret?: string;
	client_name?: string;
	redirect_uris?: string[];
	token_endpoint_auth_method?: string;
	client_id_issued_at?: number;
}

/** The method of a client that has a secret; null for a public client or one with no method. */
function authMethodOf(client: OAuthClientShape): ClientAuthMethod | null {
	const method = client.token_endpoint_auth_method;
	return method === 'client_secret_basic' || method === 'client_secret_post' ? method : null;
}

/** Loopback and private-scheme addresses belong to apps on a device (native), the rest to the web. */
function applicationType(redirectUris: string[]): 'web' | 'native' {
	const native = redirectUris.some((uri) => {
		const url = new URL(uri);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;
		return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
	});
	return native ? 'native' : 'web';
}

async function sheetFor(client: OAuthClientShape): Promise<ClientSheet> {
	const metadata = await auth.api.getOAuthServerConfig();
	return {
		clientId: client.client_id,
		clientSecret: client.client_secret ?? '',
		authorizationUrl: metadata.authorization_endpoint,
		tokenUrl: metadata.token_endpoint,
		scopes: MANUAL_CLIENT_SCOPES.join(' '),
		resource: mcpResource,
		authMethod: authMethodOf(client) ?? 'client_secret_basic'
	};
}

/**
 * Better Auth refuses a client it does not own, or does not know, alike: "not found" here.
 * Any other refusal (a client it cannot rotate, say) is a plain failure; neither becomes a 500.
 */
function refusal(err: unknown): never {
	if (err instanceof APIError) {
		const missing = err.statusCode === 401 || err.statusCode === 404;
		throw new ManualClientError(missing ? 'not_found' : 'failed');
	}
	throw err;
}

/** The clients with a secret that belong to the person; public clients have nothing to show or rotate. */
export async function listManualClients(headers: Headers): Promise<ManualClient[]> {
	const clients = ((await auth.api.getOAuthClients({ headers })) ?? []) as OAuthClientShape[];
	return clients
		.flatMap((c) => {
			const authMethod = authMethodOf(c);
			if (!authMethod) return [];
			return {
				clientId: c.client_id,
				name: c.client_name ?? c.client_id,
				redirectUris: c.redirect_uris ?? [],
				authMethod,
				createdAt: c.client_id_issued_at ? new Date(c.client_id_issued_at * 1000) : null
			};
		})
		.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
}

export interface NewManualClient {
	userId: string;
	name: string;
	redirectUris: string[];
	authMethod: ClientAuthMethod;
}

/** Creates a confidential client for the authorization code flow with PKCE and refresh tokens. */
export async function createManualClient(
	headers: Headers,
	input: NewManualClient
): Promise<ClientSheet> {
	if ((await countOwnClients(input.userId)) >= MANUAL_CLIENTS_MAX) {
		throw new ManualClientError('limit');
	}
	try {
		const created = (await auth.api.createOAuthClient({
			headers,
			body: {
				client_name: input.name,
				redirect_uris: input.redirectUris,
				token_endpoint_auth_method: input.authMethod,
				grant_types: ['authorization_code', 'refresh_token'],
				response_types: ['code'],
				scope: MANUAL_CLIENT_SCOPES.join(' '),
				application_type: applicationType(input.redirectUris)
			}
		})) as OAuthClientShape;
		return sheetFor(created);
	} catch (err) {
		if (err instanceof APIError && err.statusCode === 400) {
			const refused =
				(err.body as { error?: string } | undefined)?.error === 'invalid_redirect_uri';
			throw new ManualClientError(refused ? 'redirect_uri' : 'failed');
		}
		throw err;
	}
}

/** A new secret for the person's own client; the old one stops working at once. */
export async function rotateManualClientSecret(
	headers: Headers,
	clientId: string
): Promise<ClientSheet> {
	try {
		const rotated = (await auth.api.rotateClientSecret({
			headers,
			body: { client_id: clientId }
		})) as OAuthClientShape;
		return await sheetFor(rotated);
	} catch (err) {
		return refusal(err);
	}
}

/**
 * Deletes the person's own client and revokes every connection made through it. Ownership
 * is checked first. The connections are revoked before the client goes, so a failure in
 * between leaves nothing usable behind, and once more after it: a code exchanged between
 * the two steps made a connection the first pass did not see. Returns how many connections
 * were revoked.
 */
export async function deleteManualClient(headers: Headers, clientId: string): Promise<number> {
	try {
		await auth.api.getOAuthClient({ headers, query: { client_id: clientId } });
	} catch (err) {
		refusal(err);
	}
	const before = await revokeConnectionsOfClient(clientId);
	try {
		await auth.api.deleteOAuthClient({ headers, body: { client_id: clientId } });
	} catch (err) {
		refusal(err);
	}
	return before + (await revokeConnectionsOfClient(clientId));
}
