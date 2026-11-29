import { timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { makeSignature } from 'better-auth/crypto';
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
	const search = candidateQuery(url);
	if (!search) return null;
	return (await verifyOAuthQueryParams(search.toString(), BETTER_AUTH_SECRET)) ? search : null;
}

/** The URL's query without the parameters that are not part of a signed request, or null without a signature. */
function candidateQuery(url: URL): URLSearchParams | null {
	const search = new URLSearchParams(url.searchParams);
	for (const key of [...search.keys()]) if (key.startsWith('/')) search.delete(key);
	// Added by Better Auth when a provider sign-in fails and comes back to the sign-in page.
	for (const key of SIGN_IN_ERROR_PARAMS) search.delete(key);
	return search.has('sig') && search.has('client_id') ? search : null;
}

/** The parameters of the original request that a restarted authorization carries. */
const RESTART_KEPT_PARAMS = [
	'client_id',
	'redirect_uri',
	'response_type',
	'scope',
	'state',
	'code_challenge',
	'code_challenge_method',
	'resource'
];

/**
 * Where an expired authorization restarts. The signature covers the expiry, so a request that
 * has signed exactly as we made it but is past its time still names the client, address, scope,
 * state and code challenge that were ours; only those go to the new authorization, which checks
 * them all again. Null for a request that has not expired, or whose signature does not match.
 */
export async function restartExpiredOAuthQuery(url: URL): Promise<string | null> {
	const search = candidateQuery(url);
	if (!search || (await verifyOAuthQueryParams(search.toString(), BETTER_AUTH_SECRET))) return null;
	if (!(await signatureMatches(search))) return null;
	const kept = new URLSearchParams();
	for (const key of RESTART_KEPT_PARAMS)
		for (const value of search.getAll(key)) kept.append(key, value);
	return `/api/auth/oauth2/authorize?${kept.toString()}`;
}

/** Whether the query's signature is ours, whatever its expiry (Better Auth's own check, less the time). */
async function signatureMatches(search: URLSearchParams): Promise<boolean> {
	const signatures = search.getAll('sig');
	if (signatures.length !== 1 || !signatures[0]) return false;
	const params = new URLSearchParams(search);
	params.delete('sig');
	const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
	const canonical = new URLSearchParams(
		[...params.entries()].sort(([ka, va], [kb, vb]) => compare(ka, kb) || compare(va, vb))
	);
	const expected = Buffer.from(
		urlSafe(await makeSignature(canonical.toString(), BETTER_AUTH_SECRET))
	);
	const given = Buffer.from(urlSafe(signatures[0].replace(/ /g, '+')));
	return given.length === expected.length && timingSafeEqual(given, expected);
}

const urlSafe = (base64: string) =>
	base64.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/**
 * The client a call to Better Auth's continue or consent route is for: undefined for a call that
 * picks no connection (a no, a continue that is not after the connect page), null when the call
 * names no client.
 */
export function consentCallClient(path: string, body: unknown): string | null | undefined {
	const b = body as { accept?: unknown; postLogin?: unknown; oauth_query?: unknown } | undefined;
	const picks =
		(path === '/oauth2/consent' && b?.accept === true) ||
		(path === '/oauth2/continue' && b?.postLogin === true);
	if (!picks) return undefined;
	if (typeof b?.oauth_query !== 'string') return null;
	return new URLSearchParams(b.oauth_query).get('client_id');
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
