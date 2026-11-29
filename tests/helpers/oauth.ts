import { makeSignature } from 'better-auth/crypto';
import { BETTER_AUTH_SECRET } from '$app/env/private';

/**
 * An address of the connect page carrying an authorization request signed the way Better Auth
 * signs one, expiring `seconds` from now (a negative number: already expired).
 */
export async function signedConnectUrl(
	seconds: number,
	extra: Record<string, string> = {}
): Promise<URL> {
	const params = new URLSearchParams({
		client_id: 'assistant',
		redirect_uri: 'https://assistant.example.test/callback',
		response_type: 'code',
		scope: 'openid profile',
		state: 'abc123',
		code_challenge: 'challenge',
		code_challenge_method: 'S256',
		exp: String(Math.floor(Date.now() / 1000) + seconds),
		...extra
	});
	const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
	const canonical = new URLSearchParams(
		[...params.entries()].sort(([ka, va], [kb, vb]) => compare(ka, kb) || compare(va, vb))
	);
	params.set('sig', await makeSignature(canonical.toString(), BETTER_AUTH_SECRET));
	return new URL(`https://caderno.example.test/connect?${params.toString()}`);
}
