import { renderInBrowser } from '#lib/markdown/browser/render-in-browser.ts';
import { renderMermaidBlocks } from '#lib/markdown/mermaid.ts';
import { NO_CONTEXT, type NoteContext, type RenderWords } from '#lib/markdown/render-data.ts';

export interface DrawOptions {
	context?: NoteContext;
	words: RenderWords;
	diagramError: string;
	/** Ends the draws under way, when the editor closes. */
	signal?: AbortSignal;
}

/** Draws a piece of a note's markdown. The HTML at once when it was drawn before; '' for nothing. */
export type Draw = (markdown: string) => string | Promise<string>;

/** How many characters of HTML it keeps: code being typed is drawn again at each letter. */
const MAX_KEPT = 4_000_000;

/**
 * Draws pieces of a note with the reader's own renderer (decision 0150), off the page's main
 * thread, so what the editor shows drawn is what the reader shows. It keeps what it drew: a
 * piece comes back each time the cursor leaves it. One that could not be drawn is not tried
 * again until the editor opens again.
 */
export function drawer({ context = NO_CONTEXT, words, diagramError, signal }: DrawOptions): Draw {
	const drawn = new Map<string, string>();
	let kept = 0;
	const waiting = new Map<string, Promise<string>>();

	function keep(markdown: string, html: string): string {
		kept += markdown.length + html.length;
		for (const [oldest, old] of drawn) {
			if (kept <= MAX_KEPT) break;
			drawn.delete(oldest);
			kept -= oldest.length + old.length;
		}
		drawn.set(markdown, html);
		return html;
	}

	async function render(markdown: string): Promise<string> {
		const result = await renderInBrowser({ content: markdown, context, words }, { signal });
		if (result.status === 'aborted') return '';
		if (result.status !== 'rendered') return keep(markdown, '');
		const box = document.createElement('div');
		// The renderer's output is sanitised (decision 0132), as where the reader shows it.
		box.innerHTML = result.html;
		try {
			await renderMermaidBlocks(box, diagramError, () => signal?.aborted ?? false);
		} catch {
			// Mermaid did not load: the diagram stays as its source, as where the reader shows it.
		}
		return keep(markdown, box.innerHTML);
	}

	return (markdown) => {
		const known = drawn.get(markdown);
		if (known !== undefined) return known;
		let work = waiting.get(markdown);
		if (!work) {
			work = render(markdown).finally(() => waiting.delete(markdown));
			waiting.set(markdown, work);
		}
		return work;
	};
}
