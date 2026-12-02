import { isRedirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../tests/helpers/users';
import { cookieName } from '#lib/paraglide/runtime.js';
import { db } from '#lib/server/db/index.ts';
import { emailPreference } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { GET } from './+server';

/** A choice in the switch: the cookies it sets and where it goes back to. */
async function choose(
	query: Record<string, string>,
	headers: Record<string, string> = {},
	userId?: string
) {
	const url = new URL(`http://localhost/locale?${new URLSearchParams(query)}`);
	const set: { name: string; value: string; options: Record<string, unknown> }[] = [];
	const cookies = {
		set: (name: string, value: string, options: Record<string, unknown>) =>
			set.push({ name, value, options })
	};
	const locals = userId ? { user: { id: userId } } : {};
	try {
		// The handler redirects by throwing.
		await GET({
			request: new Request(url, { headers }),
			url,
			cookies,
			locals
		} as unknown as Parameters<typeof GET>[0]);
	} catch (thrown) {
		if (!isRedirect(thrown)) throw thrown;
		return { set, status: thrown.status, location: thrown.location };
	}
	throw new Error('no redirect');
}

describe('choosing a language', () => {
	it('stores the language and goes back to the same page, with its query', async () => {
		const { set, status, location } = await choose(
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

	it('takes the locale in any case, as Paraglide does', async () => {
		expect((await choose({ locale: 'PT-PT', back: '/' })).set[0].value).toBe('pt-pt');
		expect((await choose({ locale: 'en', back: '/' })).set[0].value).toBe('en');
	});

	it('stores the language of the emails of a person who is signed in', async () => {
		const userId = await createUser();
		const stored = async () =>
			(
				await db
					.select({ locale: emailPreference.locale })
					.from(emailPreference)
					.where(eq(emailPreference.userId, userId))
			)[0]?.locale;
		await choose({ locale: 'en', back: '/' }, {}, userId);
		expect(await stored()).toBe('en');
		await choose({ locale: 'pt-pt', back: '/' }, {}, userId);
		expect(await stored()).toBe('pt-pt');
		// A link from another site changes neither the cookie nor the emails.
		await choose({ locale: 'en', back: '/' }, { 'sec-fetch-site': 'cross-site' }, userId);
		expect(await stored()).toBe('pt-pt');
	});

	it('stores nothing for an unknown or missing language, and still goes back', async () => {
		const queries: Record<string, string>[] = [
			{ locale: 'xx', back: '/precos' },
			{ back: '/precos' }
		];
		for (const query of queries) {
			const { set, location } = await choose(query);
			expect(set).toEqual([]);
			expect(location).toBe('/precos');
		}
	});

	it('goes back only to a path of this site', async () => {
		for (const back of ['https://elsewhere.test/x', '//elsewhere.test/x', '/\\elsewhere.test']) {
			expect((await choose({ locale: 'en', back })).location, back).toBe('/notes');
		}
		expect((await choose({ locale: 'en' })).location).toBe('/notes');
	});

	it('stores nothing when another site sends the person here', async () => {
		for (const site of ['cross-site', 'same-site']) {
			const { set, location } = await choose(
				{ locale: 'pt-pt', back: '/' },
				{ 'sec-fetch-site': site }
			);
			expect(set, site).toEqual([]);
			expect(location).toBe('/');
		}
		// Typed in the address bar or opened from a bookmark.
		const typed = await choose({ locale: 'pt-pt', back: '/' }, { 'sec-fetch-site': 'none' });
		expect(typed.set).toHaveLength(1);
	});

	it('still goes back, with the cookie set, when the language of the emails is not stored', async () => {
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		try {
			// No such person: the write fails on its foreign key.
			const { set, status, location } = await choose(
				{ locale: 'en', back: '/precos' },
				{},
				randomUUID()
			);
			expect(status).toBe(303);
			expect(location).toBe('/precos');
			expect(set).toHaveLength(1);
			expect(warn).toHaveBeenCalledOnce();
		} finally {
			warn.mockRestore();
		}
	});
});
