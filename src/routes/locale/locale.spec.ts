import { isRedirect } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { cookieName } from '#lib/paraglide/runtime.js';
import { GET } from './+server';

/** A choice in the switch: the cookies it sets and where it goes back to. */
function choose(query: Record<string, string>, headers: Record<string, string> = {}) {
	const url = new URL(`http://localhost/locale?${new URLSearchParams(query)}`);
	const set: { name: string; value: string; options: Record<string, unknown> }[] = [];
	const cookies = {
		set: (name: string, value: string, options: Record<string, unknown>) =>
			set.push({ name, value, options })
	};
	try {
		// The handler redirects by throwing before it returns.
		void GET({ request: new Request(url, { headers }), url, cookies } as unknown as Parameters<
			typeof GET
		>[0]);
	} catch (thrown) {
		if (!isRedirect(thrown)) throw thrown;
		return { set, status: thrown.status, location: thrown.location };
	}
	throw new Error('no redirect');
}

describe('choosing a language', () => {
	it('stores the language and goes back to the same page, with its query', () => {
		const { set, status, location } = choose(
			{ locale: 'pt-pt', back: '/precos?from=test' },
			{ 'sec-fetch-site': 'same-origin' }
		);
		expect(status).toBe(303);
		expect(location).toBe('/precos?from=test');
		expect(set).toHaveLength(1);
		expect(set[0]).toMatchObject({
			name: cookieName,
			value: 'pt-pt',
			options: { path: '/', sameSite: 'lax' }
		});
	});

	it('takes the locale in any case, as Paraglide does', () => {
		expect(choose({ locale: 'PT-PT', back: '/' }).set[0].value).toBe('pt-pt');
		expect(choose({ locale: 'en', back: '/' }).set[0].value).toBe('en');
	});

	it('stores nothing for an unknown or missing language, and still goes back', () => {
		const queries: Record<string, string>[] = [
			{ locale: 'xx', back: '/precos' },
			{ back: '/precos' }
		];
		for (const query of queries) {
			const { set, location } = choose(query);
			expect(set).toEqual([]);
			expect(location).toBe('/precos');
		}
	});

	it('goes back only to a path of this site', () => {
		for (const back of ['https://elsewhere.test/x', '//elsewhere.test/x', '/\\elsewhere.test']) {
			expect(choose({ locale: 'en', back }).location, back).toBe('/notes');
		}
		expect(choose({ locale: 'en' }).location).toBe('/notes');
	});

	it('stores nothing when another site sends the person here', () => {
		for (const site of ['cross-site', 'same-site']) {
			const { set, location } = choose({ locale: 'pt-pt', back: '/' }, { 'sec-fetch-site': site });
			expect(set, site).toEqual([]);
			expect(location).toBe('/');
		}
		// Typed in the address bar or opened from a bookmark.
		expect(choose({ locale: 'pt-pt', back: '/' }, { 'sec-fetch-site': 'none' }).set).toHaveLength(
			1
		);
	});
});
