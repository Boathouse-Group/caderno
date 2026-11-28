import { describe, expect, it } from 'vitest';
import { auth } from '#lib/server/auth.ts';
import { AUTH_WORDS, routePattern } from './scrub';

/** The literal words of every path Better Auth serves in this app, parameters left out. */
function endpointWords(): Set<string> {
	const words = new Set<string>();
	for (const endpoint of Object.values(auth.api)) {
		const path = (endpoint as { path?: string }).path;
		for (const segment of path?.split('/') ?? []) {
			if (segment && !segment.startsWith(':') && !segment.includes('*')) words.add(segment);
		}
	}
	return words;
}

describe('the words of the auth paths', () => {
	it('are the words of the endpoints Better Auth serves in this app', { timeout: 30_000 }, () => {
		expect([...AUTH_WORDS].sort()).toEqual([...endpointWords()].sort());
	});

	it('keep the endpoints and hide what comes after them', () => {
		expect(routePattern('/api/auth/oauth2/callback/abcxyz/secrettoken')).toBe(
			'/api/auth/oauth2/callback/[param]/[param]'
		);
		expect(routePattern('/api/auth/verify-email/abcdefghijklmnop')).toBe(
			'/api/auth/verify-email/[param]'
		);
		expect(routePattern('/api/auth/callback/google')).toBe('/api/auth/callback/[param]');
		expect(routePattern('/api/auth/sign-in/magic-link')).toBe('/api/auth/sign-in/magic-link');
	});
});
