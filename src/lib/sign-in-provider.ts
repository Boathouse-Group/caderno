/** Google is the preset provider: an OpenID Connect provider with this issuer. */
export const GOOGLE_ISSUER = 'https://accounts.google.com';

/** Better Auth's id of the sign-in provider, part of its redirect URI and of linked accounts. */
export type SignInProviderId = 'google' | 'oidc';

/** The redirect URI an admin registers with the provider, for the app at `origin`. */
export function providerRedirectUri(origin: string, id: SignInProviderId): string {
	return `${new URL(origin).origin}/api/auth/callback/${id}`;
}
