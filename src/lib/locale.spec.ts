import { describe, expect, it } from 'vitest';
import { cookieName, locales } from '#lib/paraglide/runtime.js';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import {
	languageName,
	languageOptions,
	languageTag,
	localeForTag,
	withOurLocales
} from './locale.ts';

/** The language a request gets, through the same path as hooks.server.ts. */
async function resolved(headers: Record<string, string>) {
	const request = new Request('http://localhost/precos', { headers });
	const response = await paraglideMiddleware(
		withOurLocales(request),
		({ locale }) => new Response(locale)
	);
	return { locale: await response.text(), vary: response.headers.get('vary') };
}

const language = (header: string) => resolved({ 'accept-language': header });

describe('the default language', () => {
	it('opens a Portuguese browser in Portuguese, whatever its region', async () => {
		for (const header of ['pt-BR', 'pt-PT', 'pt', 'PT-br', 'pt-AO;q=0.8']) {
			expect((await language(header)).locale, header).toBe('pt-pt');
		}
	});

	it('opens an English browser in English', async () => {
		for (const header of ['en-US', 'en-GB', 'en']) {
			expect((await language(header)).locale, header).toBe('en');
		}
	});

	it('falls back to English for a language we lack, any language, or none', async () => {
		for (const header of ['de-DE', 'de-DE,de;q=0.9', 'ja', '*', 'x-invalid-;q=1']) {
			expect((await language(header)).locale, header).toBe('en');
		}
		expect((await resolved({})).locale).toBe('en');
	});

	it("follows the browser's order and weights", async () => {
		// A Brazilian Chrome: Portuguese first, English after it.
		expect((await language('pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7')).locale).toBe('pt-pt');
		expect((await language('en-GB,en;q=0.9,pt-PT;q=0.8')).locale).toBe('en');
		// German first, which we lack, then Portuguese before English.
		expect((await language('de-DE,de;q=0.9,pt;q=0.8,en;q=0.7')).locale).toBe('pt-pt');
		expect((await language('en;q=0.5,pt-BR;q=0.9')).locale).toBe('pt-pt');
		// A range refused with q=0 is never taken.
		expect((await language('pt-BR;q=0,de')).locale).toBe('en');
	});

	it('lets the choice in the switch win over the browser', async () => {
		const chosen = (locale: string, header: string) =>
			resolved({ cookie: `${cookieName}=${locale}`, 'accept-language': header });
		expect((await chosen('en', 'pt-BR')).locale).toBe('en');
		expect((await chosen('en', 'pt-PT,pt;q=0.9')).locale).toBe('en');
		expect((await chosen('pt-pt', 'en-US')).locale).toBe('pt-pt');
		expect((await chosen('pt-pt', 'de-DE')).locale).toBe('pt-pt');
		// An unknown value in the cookie is no choice.
		expect((await chosen('xx', 'pt-BR')).locale).toBe('pt-pt');
	});

	it('tells caches the page varies with the cookie and the browser languages', async () => {
		const { vary } = await language('pt-BR');
		expect(vary).toContain('Cookie');
		expect(vary).toContain('Accept-Language');
	});
});

describe('localeForTag', () => {
	it('maps a tag to our locale of the same language', () => {
		expect(localeForTag('pt-BR')).toBe('pt-pt');
		expect(localeForTag('pt')).toBe('pt-pt');
		expect(localeForTag('en-AU')).toBe('en');
		expect(localeForTag('de')).toBeUndefined();
		expect(localeForTag('*')).toBeUndefined();
		expect(localeForTag('')).toBeUndefined();
	});

	it('leaves a request without the header, or with nothing to map, as it is', () => {
		const none = new Request('http://localhost/');
		expect(withOurLocales(none)).toBe(none);
		const german = new Request('http://localhost/', { headers: { 'accept-language': 'de' } });
		expect(withOurLocales(german)).toBe(german);
		const brazil = new Request('http://localhost/', {
			headers: { 'accept-language': 'pt-BR,pt;q=0.9,de;q=0.5' }
		});
		expect(withOurLocales(brazil).headers.get('accept-language')).toBe(
			'pt-pt,pt-pt;q=0.9,de;q=0.5'
		);
	});
});

describe('the language names', () => {
	it('names every locale in its own language, from the list of locales', () => {
		expect(languageOptions()).toEqual([
			{ locale: 'en', lang: 'en', name: 'English' },
			{ locale: 'pt-pt', lang: 'pt-PT', name: 'Português' }
		]);
		expect(languageOptions().map((option) => option.locale)).toEqual(locales);
	});

	it('leaves the region out while a language has one variant', () => {
		expect(languageName('pt-pt', ['en', 'pt-pt'])).toBe('Português');
		expect(languageName('en', ['en', 'pt-pt'])).toBe('English');
		expect(languageName('en-gb', ['en-gb', 'pt-pt'])).toBe('English');
		expect(languageName('de', ['en', 'de'])).toBe('Deutsch');
	});

	it('shows the region once a language has two variants', () => {
		const all = ['en', 'pt-pt', 'pt-br'];
		expect(languageName('pt-pt', all)).toBe('Português (Portugal)');
		expect(languageName('pt-br', all)).toBe('Português (Brasil)');
		// English keeps its single variant, so no region.
		expect(languageName('en', all)).toBe('English');
		expect(languageName('en-gb', ['en-us', 'en-gb'])).toBe('English (United Kingdom)');
	});

	it('writes the BCP 47 tag with the region in upper case', () => {
		expect(languageTag('pt-pt')).toBe('pt-PT');
		expect(languageTag('en')).toBe('en');
	});
});
