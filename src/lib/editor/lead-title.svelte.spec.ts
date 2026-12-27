import { describe, expect, it } from 'vitest';
import { leftOutTitle } from './lead-title.ts';

/** What the reader shows, as the page has it. */
function shown(html: string): Element {
	const note = document.createElement('div');
	note.innerHTML = html;
	return note;
}

describe('the title the reader left out', () => {
	it.each([
		['# notas_do_projeto\n\nTexto', '<p>Texto</p>', true],
		['---\r\na: 1\r\n---\r\n\r\n# A &amp; B\r\n\r\nTexto', '<p>Texto</p>', true],
		['# Um\n\n# Dois', '<h1>Dois</h1>', true],
		['Um\n===\n\nTexto', '<p>Texto</p>', true],
		['# Outro nome\n\nTexto', '<h1>Outro nome</h1><p>Texto</p>', false],
		['Texto\n\n# Um', '<p>Texto</p><h1>Um</h1>', false],
		['## Um', '<h2>Um</h2>', false],
		['', '', false]
	])('%j', (markdown, html, left) => {
		expect(leftOutTitle(markdown, shown(html))).toBe(left);
	});
});
