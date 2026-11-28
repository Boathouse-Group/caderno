import { OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, OIDC_ISSUER, OIDC_NAME } from '$app/env/private';
import { GOOGLE_ISSUER, type SignInProviderId } from '#lib/sign-in-provider.ts';

/** The one OpenID Connect provider people may sign in with, as configured. */
export interface SignInProvider {
	id: SignInProviderId;
	/** Shown on the sign-in button. */
	name: string;
	issuer: string;
	discoveryUrl: string;
	clientId: string;
	clientSecret: string;
}

export interface ProviderSettings {
	clientId?: string;
	clientSecret?: string;
	issuer?: string;
	name?: string;
}

/**
 * The provider described by the settings, or null while the client id or secret is missing.
 * Google is the preset: without an issuer, the provider is Google.
 */
export function providerFromSettings(settings: ProviderSettings): SignInProvider | null {
	const clientId = settings.clientId?.trim();
	const clientSecret = settings.clientSecret?.trim();
	if (!clientId || !clientSecret) return null;
	const issuer = (settings.issuer?.trim() || GOOGLE_ISSUER).replace(/\/+$/, '');
	const google = issuer === GOOGLE_ISSUER;
	return {
		id: google ? 'google' : 'oidc',
		name: settings.name?.trim() || (google ? 'Google' : new URL(issuer).host),
		issuer,
		discoveryUrl: `${issuer}/.well-known/openid-configuration`,
		clientId,
		clientSecret
	};
}

export const signInProvider = providerFromSettings({
	clientId: OIDC_CLIENT_ID,
	clientSecret: OIDC_CLIENT_SECRET,
	issuer: OIDC_ISSUER,
	name: OIDC_NAME
});
