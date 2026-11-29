import { createRawSnippet, type Snippet } from 'svelte';

const ESCAPES: Record<string, string> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;'
};

/**
 * A snippet of plain text, for a story's `children` and other snippet args. A message function
 * (`m.common_copy`) is read at each render, so the text follows the toolbar's language.
 */
export function text(value: string | (() => string)): Snippet {
	return createRawSnippet(() => ({
		render: () => {
			const raw = typeof value === 'function' ? value() : value;
			return `<span>${raw.replace(/[&<>"']/g, (c) => ESCAPES[c])}</span>`;
		}
	}));
}
