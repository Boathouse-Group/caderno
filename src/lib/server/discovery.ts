import {
	oauthProviderAuthServerMetadata,
	oauthProviderOpenIdConfigMetadata
} from '@better-auth/oauth-provider';
import { auth } from '#lib/server/auth.ts';

const serveAuthServerMetadata = oauthProviderAuthServerMetadata(auth);
const serveOpenIdConfig = oauthProviderOpenIdConfigMetadata(auth);

/**
 * The authorization server's metadata at the bare origin root, for clients that look there
 * before (or instead of) the issuer path. The same documents Better Auth serves at
 * `/.well-known/oauth-authorization-server/api/auth` and
 * `/api/auth/.well-known/openid-configuration`, built by its own helpers.
 */
const ROOT_DOCUMENTS: Record<string, (request: Request) => Promise<Response>> = {
	'/.well-known/oauth-authorization-server': serveAuthServerMetadata,
	'/.well-known/openid-configuration': serveOpenIdConfig,
	'/.well-known/openid-configuration/api/auth': serveOpenIdConfig
};

/** The response for a root discovery path, or null when the path is not one. */
export function rootDiscoveryResponse(path: string, request: Request): Promise<Response> | null {
	const serve = ROOT_DOCUMENTS[path];
	if (!serve || (request.method !== 'GET' && request.method !== 'HEAD')) return null;
	return serve(request);
}
