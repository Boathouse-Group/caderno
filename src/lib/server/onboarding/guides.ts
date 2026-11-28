import { ORIGIN } from '$app/env/private';
import { appPaths } from '#lib/paths.ts';
import type { GuideContext, GuideOAuth } from '#lib/onboarding/guides.ts';
import { auth } from '#lib/server/auth.ts';
import { MANUAL_CLIENT_SCOPES } from '#lib/server/oauth-clients/manual.ts';

/** The notebook's MCP address, as every guide gives it (no trailing slash). */
export const connectorUrl = () => new URL(appPaths.mcp, ORIGIN).href;

/** The values a manual OAuth client's form asks for, from the authorization server itself. */
async function guideOAuth(mcpUrl: string): Promise<GuideOAuth> {
	const metadata = await auth.api.getOAuthServerConfig();
	return {
		authorizationUrl: metadata.authorization_endpoint,
		tokenUrl: metadata.token_endpoint,
		scopes: MANUAL_CLIENT_SCOPES.join(' '),
		resourceParameter: `&resource=${encodeURIComponent(mcpUrl)}`,
		host: new URL(ORIGIN).host
	};
}

/** What the guides fill in: the MCP address, and the OAuth values when a guide needs them. */
export async function guideContext(withOAuth: boolean): Promise<GuideContext> {
	const url = connectorUrl();
	return { connectorUrl: url, oauth: withOAuth ? await guideOAuth(url) : null };
}
