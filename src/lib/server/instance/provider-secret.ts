export interface ProviderClient {
	/** The issuer, `''` for Google. */
	issuer: string;
	clientId: string;
}

function sameIssuer(a: string, b: string): boolean {
	return a.trim().replace(/\/+$/, '') === b.trim().replace(/\/+$/, '');
}

/**
 * The client secret to save for the sign-in provider in the form. A typed secret always
 * wins. The saved one is reused only for the same provider and client id it was saved for:
 * pointing the form at another provider must never send it there. `missing` says the person
 * has to type the secret.
 */
export function resolveProviderSecret(
	typed: string,
	form: ProviderClient,
	running: ProviderClient & { secret: string }
): { secret: string; missing: boolean } {
	if (typed) return { secret: typed, missing: false };
	const unchanged =
		running.secret !== '' &&
		sameIssuer(form.issuer, running.issuer) &&
		form.clientId === running.clientId;
	if (unchanged) return { secret: running.secret, missing: false };
	return { secret: '', missing: true };
}
