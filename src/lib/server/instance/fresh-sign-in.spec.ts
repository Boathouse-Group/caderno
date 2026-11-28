import { describe, expect, it } from 'vitest';
import { FRESH_SIGN_IN_MINUTES, isFreshSignIn } from './fresh-sign-in';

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
