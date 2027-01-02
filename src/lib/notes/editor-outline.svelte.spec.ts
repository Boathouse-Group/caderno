import type { EditorView } from '@codemirror/view';
import { expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../routes/layout.css';
import NoteEditor from '#lib/components/notes/NoteEditor.svelte';
import { goToLine } from './editor-outline.ts';

it('a chosen heading keeps the cursor, and what is typed goes there', async () => {
	const props = $state({
		value: '## One\n\nText.\n\n## Two\n\nText.\n\n## Three\n\nText.\n',
		label: 'Note text',
		view: undefined as EditorView | undefined
	});
	await render(NoteEditor, {
		label: props.label,
		get value() {
			return props.value;
		},
		set value(next) {
			props.value = next;
		},
		get view() {
			return props.view;
		},
		set view(next) {
			props.view = next;
		}
	});
	const area = page.getByRole('textbox', { name: 'Note text' });
	await expect.element(area).toHaveFocus();
	const button = document.body.appendChild(document.createElement('button'));
	const view = props.view!;

	// The wrong place won only some of the times, so more than one choice.
	for (const line of [5, 9, 1, 9, 5, 1, 5, 9]) {
		// The list of headings has the focus when one is chosen.
		button.focus();
		await expect.poll(() => view.hasFocus).toBe(false);
		goToLine(view, line);
		await expect.element(area).toHaveFocus();
		// The browser tells the editor of its own cursor a moment after the focus.
		await new Promise((done) => setTimeout(done, 50));
		expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(line);
	}
	await userEvent.keyboard('Before ');
	expect(props.value).toContain('\n\nBefore ## Three\n');
	button.remove();
});
