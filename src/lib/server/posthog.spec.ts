import { describe, expect, it } from 'vitest';
import { analyticsId, requestPath } from './posthog';

describe('the id PostHog knows a person by', () => {
	it('is stable for an account, differs between accounts and is not the account id', () => {
		const id = analyticsId('user-a');
		expect(analyticsId('user-a')).toBe(id);
		expect(analyticsId('user-b')).not.toBe(id);
		expect(id).not.toContain('user-a');
		expect(id).toMatch(/^[A-Za-z0-9_-]{43}$/);
	});

	it('has no request outside one', () => {
		expect(requestPath()).toBeNull();
	});
});
