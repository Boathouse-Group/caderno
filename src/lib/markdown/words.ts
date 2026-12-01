import { m } from '#lib/paraglide/messages.js';
import type { Locale } from '#lib/paraglide/runtime.js';
import type { RendererWords } from './render.ts';

/**
 * The renderer's words in `locale`, or in the language of the request. The renderer takes
 * them as text and imports no translations, so that it runs as it is in the render worker
 * (decision 0135); a legal or docs page passes the language of its text, an email English.
 */
export function rendererWords(locale?: Locale): RendererWords {
	const options = locale ? { locale } : undefined;
	return {
		imageHidden: m.notes_image_hidden({}, options),
		imageOpen: m.notes_image_open({ host: '{host}' }, options),
		newTab: m.notes_new_tab({}, options),
		queryHidden: m.notes_query_hidden({}, options),
		footnotes: m.notes_footnotes({}, options),
		footnoteBack: m.notes_footnote_back({ n: '{n}' }, options)
	};
}
