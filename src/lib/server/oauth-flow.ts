import { eq } from 'drizzle-orm';
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider';
import { BETTER_AUTH_SECRET } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { oauthClient } from '#lib/server/db/schema.ts';

/**
 * Parameters dropped when the authorization restarts after sign-in: the signature that
 * Better Auth adds, and the login prompts the person has just answered (keeping them
 * would send the browser back to the sign-in page forever).
 */
const RESTART_DROPPED_PARAMS = ['sig', 'exp', 'ba_iat', 'ba_param', 'prompt', 'max_age'];

/** The error of a failed provider sign-in, never part of an authorization request. */
export const SIGN_IN_ERROR_PARAMS = ['error', 'error_description'];

/**
 * The authorization request our authorization server signed and handed to one of our
 * pages, or null when the URL carries none or the signature does not match.
 * SvelteKit's named-action parameter (`/allow`) is not part of it.
 */
export async function signedOAuthQuery(url: URL): Promise<URLSearchParams | null> {
	const search = new URLSearchParams(url.searchParams);
	for (const key of [...search.keys()]) if (key.startsWith('/')) search.delete(key);
	// Added by Better Auth when a provider sign-in fails and comes back to the sign-in page.
	for (const key of SIGN_IN_ERROR_PARAMS) search.delete(key);
	if (!search.has('sig') || !search.has('client_id')) return null;
	return (await verifyOAuthQueryParams(search.toString(), BETTER_AUTH_SECRET)) ? search : null;
}

/**
 * The authorization endpoint URL that restarts the flow described by a signed query.
 * Used after a magic-link sign-in, which cannot carry the query itself.
 */
export function authorizeUrlFor(search: URLSearchParams): string {
	const params = new URLSearchParams(search);
	for (const p of RESTART_DROPPED_PARAMS) params.delete(p);
	return `/api/auth/oauth2/authorize?${params.toString()}`;
}

export interface ClientInfo {
	clientId: string;
	name: string;
	uri: string | null;
	icon: string | null;
}

export async function clientInfo(clientId: string): Promise<ClientInfo> {
	const [row] = await db
		.select()
		.from(oauthClient)
		.where(eq(oauthClient.clientId, clientId))
		.limit(1);
	return {
		clientId,
		name: row?.name || clientId,
		uri: row?.uri ?? null,
		icon: row?.icon ?? null
	};
}
