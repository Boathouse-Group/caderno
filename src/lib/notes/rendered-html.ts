/**
 * The HTML of the last notes this tab rendered, by their render input (decision 0150), so a
 * page that shows a note again with the same input (Back, Forward, a link to a note seen a
 * moment ago) shows it at once. Only in the browser: on the server it would be shared between
 * readers.
 */
import type { BrowserRenderInput } from '#lib/markdown/browser/render-in-browser.ts';

/** How many inputs the tab keeps the HTML of. */
export const KEPT_RENDERS = 4;

/** The input as one string: the text, the page's words, and every note and link it names. */
export function renderKey({ content, context, words }: BrowserRenderInput): string {
	const notes = [...context.notes].map(([path, note]) => [
		path,
		note && [note.content, [...note.links]]
	]);
	return JSON.stringify([content, words, context.path ?? null, notes]);
}

export class RenderedHtml {
	readonly #kept = new Map<string, string>();

	constructor(readonly size = KEPT_RENDERS) {}

	/** The HTML of `key`, or null; it becomes the newest. */
	get(key: string): string | null {
		const html = this.#kept.get(key);
		if (html === undefined) return null;
		this.#kept.delete(key);
		this.#kept.set(key, html);
		return html;
	}

	/** Keeps `html` for `key`; past `size` the oldest goes. */
	set(key: string, html: string): void {
		this.#kept.delete(key);
		this.#kept.set(key, html);
		for (const oldest of this.#kept.keys()) {
			if (this.#kept.size <= this.size) break;
			this.#kept.delete(oldest);
		}
	}
}

/** The tab's renders. Read and written only in the browser. */
export const renderedHtml = new RenderedHtml();
