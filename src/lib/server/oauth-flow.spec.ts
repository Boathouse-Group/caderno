import { describe, expect, it } from 'vitest';
import { signedConnectUrl as signedUrl } from '../../../tests/helpers/oauth';
import { restartExpiredOAuthQuery, signedOAuthQuery } from './oauth-flow';

describe('restarting an expired authorization', () => {
	it('does nothing for a request that is still valid', async () => {
		const url = await signedUrl(300);
		expect(await signedOAuthQuery(url)).not.toBeNull();
		expect(await restartExpiredOAuthQuery(url)).toBeNull();
	});

	it('restarts an expired one with its own client, address, scope, state and challenge', async () => {
		const url = await signedUrl(-60, {
			ba_pl: 'some-session',
			ba_iat: '1',
			prompt: 'login',
			max_age: '0',
			login_hint: 'someone@example.test'
		});
		expect(await signedOAuthQuery(url)).toBeNull();
		const restart = await restartExpiredOAuthQuery(url);
		expect(restart).not.toBeNull();
		const target = new URL(restart!, 'https://caderno.example.test');
		expect(target.pathname).toBe('/api/auth/oauth2/authorize');
		expect(Object.fromEntries(target.searchParams)).toEqual({
			client_id: 'assistant',
			redirect_uri: 'https://assistant.example.test/callback',
			response_type: 'code',
			scope: 'openid profile',
			state: 'abc123',
			code_challenge: 'challenge',
			code_challenge_method: 'S256'
		});
	});

	it('restarts nothing from a request whose parameters were changed', async () => {
		const url = await signedUrl(-60);
		const changed = new URL(url);
		changed.searchParams.set('redirect_uri', 'https://evil.example.test/callback');
		expect(await restartExpiredOAuthQuery(changed)).toBeNull();
		const newer = new URL(url);
		newer.searchParams.set('exp', String(Math.floor(Date.now() / 1000) + 600));
		expect(await restartExpiredOAuthQuery(newer)).toBeNull();
		const unsigned = new URL(url);
		unsigned.searchParams.delete('sig');
		expect(await restartExpiredOAuthQuery(unsigned)).toBeNull();
		const twice = new URL(url);
		twice.searchParams.append('sig', twice.searchParams.get('sig')!);
		expect(await restartExpiredOAuthQuery(twice)).toBeNull();
		const forged = new URL(url);
		forged.searchParams.set('sig', 'AAAA');
		expect(await restartExpiredOAuthQuery(forged)).toBeNull();
	});

	it('ignores what the page adds to its address, as the valid request does', async () => {
		const url = await signedUrl(-60);
		url.search += '&/allow=';
		url.searchParams.set('error', 'access_denied');
		expect(await restartExpiredOAuthQuery(url)).toContain('client_id=assistant');
	});
});
