import { describe, expect, it } from 'vitest';
import { ORIGIN } from '$app/env/private';
import { auth } from './auth';
import { rootDiscoveryResponse } from './discovery';

async function json(response: Response | Promise<Response> | null): Promise<unknown> {
	if (!response) throw new Error('no response');
	const r = await response;
	expect(r.status).toBe(200);
	return r.json();
}

function get(path: string): Request {
	return new Request(new URL(path, ORIGIN));
}

describe('discovery at the origin root', () => {
	it('serves the authorization server metadata of the issuer path at the bare root', async () => {
		const issuerPath = await json(
			auth.handler(get('/.well-known/oauth-authorization-server/api/auth'))
		);
		const root = await json(
			rootDiscoveryResponse('/.well-known/oauth-authorization-server', get('/'))
		);
		expect(root).toEqual(issuerPath);
		expect(root).toMatchObject({
			issuer: `${ORIGIN}/api/auth`,
			code_challenge_methods_supported: ['S256']
		});
	});

	it('serves the OpenID configuration at the root and at the path-inserted form', async () => {
		const own = await json(auth.handler(get('/api/auth/.well-known/openid-configuration')));
		for (const path of [
			'/.well-known/openid-configuration',
			'/.well-known/openid-configuration/api/auth'
		]) {
			expect(await json(rootDiscoveryResponse(path, get(path)))).toEqual(own);
		}
	});

	it('answers only reads, and only its own paths', () => {
		const post = new Request(new URL('/.well-known/openid-configuration', ORIGIN), {
			method: 'POST'
		});
		expect(rootDiscoveryResponse('/.well-known/openid-configuration', post)).toBeNull();
		expect(rootDiscoveryResponse('/.well-known/oauth-protected-resource', get('/'))).toBeNull();
		expect(rootDiscoveryResponse('/notes', get('/notes'))).toBeNull();
	});
});
