import { locales, toLocale, type Locale } from '#lib/paraglide/runtime.js';

/** A locale's BCP 47 tag, with the region in upper case: `pt-pt` is `pt-PT`. */
export function languageTag(locale: Locale): string {
	return new Intl.Locale(locale).baseName;
}

/**
 * The name of `locale` in its own language, among `all`: the language alone while it is the only
 * variant of its language ("Português"), with the region once there are two ("Português
 * (Portugal)", "Português (Brasil)").
 */
export function languageName(locale: string, all: readonly string[]): string {
	const tag = new Intl.Locale(locale);
	const variants = all.filter((other) => new Intl.Locale(other).language === tag.language);
	const named = variants.length > 1 ? tag.baseName : tag.language;
	const name =
		new Intl.DisplayNames([tag.baseName], { type: 'language', languageDisplay: 'standard' }).of(
			named
		) ?? tag.baseName;
	return name.charAt(0).toLocaleUpperCase(tag.baseName) + name.slice(1);
}

/**
 * Every locale named in its own language, for the language switch. Derived from `locales`, so a
 * new locale needs no change here.
 */
export function languageOptions(): { locale: Locale; lang: string; name: string }[] {
	return locales.map((locale) => ({
		locale,
		lang: languageTag(locale),
		name: languageName(locale, locales)
	}));
}

/**
 * Our locale for one language range from the browser: the same tag, else the locale of the same
 * language in any region (`pt-BR` and `pt` are `pt-pt`). None for a language we lack, or `*`.
 */
export function localeForTag(tag: string): Locale | undefined {
	const exact = toLocale(tag);
	if (exact) return exact;
	let language: string;
	try {
		language = new Intl.Locale(tag).language;
	} catch {
		return undefined;
	}
	return locales.find((locale) => new Intl.Locale(locale).language === language);
}

/**
 * The request with each range of its Accept-Language header that we have a locale for replaced by
 * that locale, its weight kept. Paraglide's `preferredLanguage` strategy then picks Portuguese for
 * any Portuguese browser, in the browser's order; it matches only a whole tag or its bare
 * language, and `pt-pt` is neither for `pt-BR`.
 */
export function withOurLocales(request: Request): Request {
	const header = request.headers.get('accept-language');
	if (!header) return request;
	const mapped = header
		.split(',')
		.map((range) => {
			const [tag, ...params] = range.split(';');
			const locale = localeForTag(tag.trim());
			return locale ? [locale, ...params].join(';') : range;
		})
		.join(',');
	if (mapped === header) return request;
	const headers = new Headers(request.headers);
	headers.set('accept-language', mapped);
	return new Request(request, { headers });
}
