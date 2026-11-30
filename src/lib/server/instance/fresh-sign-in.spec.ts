import { describe, expect, it } from 'vitest';
import { FRESH_SIGN_IN_MINUTES, isFreshSignIn, needsRecentSignIn } from './fresh-sign-in';

describe('a recent sign-in for the instance settings', () => {
	const now = new Date('2026-11-26T12:00:00Z');
	const ago = (minutes: number) => ({ createdAt: new Date(now.getTime() - minutes * 60_000) });

	it('is a session created in the last few minutes', () => {
		expect(isFreshSignIn(ago(0), now)).toBe(true);
		expect(isFreshSignIn(ago(FRESH_SIGN_IN_MINUTES), now)).toBe(true);
		expect(isFreshSignIn(ago(FRESH_SIGN_IN_MINUTES + 1), now)).toBe(false);
		expect(isFreshSignIn({ createdAt: ago(1).createdAt.toISOString() }, now)).toBe(true);
	});

	it('is never a missing session or one from the future', () => {
		expect(isFreshSignIn(undefined, now)).toBe(false);
		expect(isFreshSignIn(ago(-5), now)).toBe(false);
	});
});

describe('the Better Auth routes that need a recent sign-in', () => {
	it('are the passkey registration routes, the session routes and a yes at the consent route', () => {
		expect(needsRecentSignIn('/passkey/generate-register-options', undefined)).toBe(true);
		expect(needsRecentSignIn('/passkey/verify-registration', {})).toBe(true);
		expect(needsRecentSignIn('/revoke-other-sessions', undefined)).toBe(true);
		expect(needsRecentSignIn('/revoke-sessions', undefined)).toBe(true);
		expect(needsRecentSignIn('/revoke-session', { token: 't' })).toBe(true);
		expect(needsRecentSignIn('/oauth2/consent', { accept: true })).toBe(true);
	});

	it('never a no at the consent route, nor the other routes', () => {
		expect(needsRecentSignIn('/oauth2/consent', { accept: false })).toBe(false);
		expect(needsRecentSignIn('/oauth2/consent', { accept: 'true' })).toBe(false);
		expect(needsRecentSignIn('/oauth2/consent', undefined)).toBe(false);
		expect(needsRecentSignIn('/oauth2/continue', { postLogin: true })).toBe(false);
		expect(needsRecentSignIn('/passkey/delete-passkey', {})).toBe(false);
	});
});
