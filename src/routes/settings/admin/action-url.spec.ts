import { describe, expect, it } from 'vitest';
import { actionOn } from './action-url';

describe('actionOn', () => {
	it("keeps the page's query, so the post lands on the same page", () => {
		const url = new URL('https://n.example/settings/admin?q=ana%40x.test&account=abc');
		expect(actionOn(url, 'setPlan')).toBe('?q=ana%40x.test&account=abc&/setPlan');
	});

	it('drops an earlier action and works without a query', () => {
		expect(actionOn(new URL('https://n.example/settings/admin?/suspend'), 'reactivate')).toBe(
			'?/reactivate'
		);
		expect(actionOn(new URL('https://n.example/settings/admin'), 'signups')).toBe('?/signups');
	});
});
