import { describe, expect, it } from 'vitest';
import { signInNext } from './next';

const at = (query: string) => new URL(`https://app.test/login${query}`);

describe('the page a sign-in continues to', () => {
	it('is the team settings when asked', () => {
		expect(signInNext(at('?next=%2Fsettings%2Fteam'))).toBe('/settings/team');
	});

	it('is nothing for any other page or site, so the parameter cannot redirect elsewhere', () => {
		for (const next of [
			'',
			'/notes',
			'//evil.test/settings/team',
			'/\\evil.test',
			'https://evil.test/settings/team',
			'/settings/team/../../x'
		]) {
			expect(signInNext(at(`?${new URLSearchParams({ next })}`)), next).toBeNull();
		}
		expect(signInNext(at(''))).toBeNull();
	});
});
