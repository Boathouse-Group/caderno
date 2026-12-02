import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import NoteBody from './NoteBody.svelte';
import NoteLoading from './NoteLoading.svelte';

const input = {
	context: { path: 'Note.md', notes: new Map() },
	words: { title: 'Note', words: {} } as never
};

describe('the note body in the HTML from the server', () => {
	it('holds the note as plain text for a page without JavaScript, with no busy mark', () => {
		const { body } = render(NoteBody, {
			props: { content: 'A **note**', render: input, 'data-testid': 'note-body' }
		});
		// Nothing without JavaScript would clear a busy mark.
		expect(body).not.toContain('aria-busy');
		expect(body).toContain('<noscript>');
		expect(body).toContain('class="note-plain"');
		expect(body).toContain('A **note**');
	});

	it('marks the content busy only after it mounted in a browser', () => {
		const { body } = render(NoteLoading, {
			props: { loading: true, children: (() => {}) as never }
		});
		expect(body).not.toContain('aria-busy');
		expect(body).not.toContain('inert');
	});
});
