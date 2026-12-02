/**
 * The HTML of the last notes this tab rendered, by their render input (decision 0150), so a
 * page that shows a note again with the same input (Back, Forward, a link to a note seen a
 * moment ago) shows it at once. Only in the browser: on the server it would be shared between
 * readers.
 */
import type { BrowserRenderInput } from '#lib/markdown/browser/render-in-browser.ts';
import type { RenderedNote } from '#lib/markdown/browser/render-job.ts';

/** How many inputs the tab keeps the HTML of. */
export const KEPT_RENDERS = 4;

/**
 * The input as one string: the text, the page's words, every note and link it names, and
 * whether the render gives the title.
 */
export function renderKey({ content, context, words, titleOf }: BrowserRenderInput): string {
	const notes = [...context.notes].map(([path, note]) => [
		path,
		note && [note.content, [...note.links]]
	]);
	return JSON.stringify([content, words, context.path ?? null, notes, titleOf ?? null]);
}

export class RenderedHtml<T = RenderedNote> {
	readonly #kept = new Map<string, T>();

	constructor(readonly size = KEPT_RENDERS) {}

	/** The render of `key`, or null; it becomes the newest. */
	get(key: string): T | null {
		const html = this.#kept.get(key);
		if (html === undefined) return null;
		this.#kept.delete(key);
		this.#kept.set(key, html);
		return html;
	}

	/** Keeps `html` for `key`; past `size` the oldest goes. */
	set(key: string, html: T): void {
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

/**
 * The inputs whose render timed out or failed in this tab, so a page that shows one again (Back,
 * Forward, a link to the same note) shows the plain text at once and does not wait out the time
 * limit again, with the title the render read before it failed. Bounded like the renders; a
 * reload of the tab starts it afresh.
 */
export class FailedRenders {
	readonly #kept = new Map<string, string | undefined>();

	constructor(readonly size = KEPT_RENDERS) {}

	has(key: string): boolean {
		return this.#kept.has(key);
	}

	/** The title kept for a failed `key`, when the render read one. */
	titleOf(key: string): string | undefined {
		return this.#kept.get(key);
	}

	/** Remembers `key` and its title; past `size` the oldest goes. */
	add(key: string, title?: string): void {
		this.#kept.delete(key);
		this.#kept.set(key, title);
		for (const oldest of this.#kept.keys()) {
			if (this.#kept.size <= this.size) break;
			this.#kept.delete(oldest);
		}
	}
}

/** The tab's failed renders. Read and written only in the browser. */
export const failedRenders = new FailedRenders();
