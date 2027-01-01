import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorView } from '@codemirror/view';
import { render } from 'vitest-browser-svelte';
import NoteEditor from '#lib/components/notes/NoteEditor.svelte';
import { renderInBrowser } from '#lib/markdown/browser/render-in-browser.ts';
import { drawer } from './draw.ts';

vi.mock('#lib/markdown/browser/render-in-browser.ts', () => ({ renderInBrowser: vi.fn() }));

const options = {
	words: { words: {} as never, missingLabel: '' },
	diagramError: ''
};
const settle = () => new Promise((done) => setTimeout(done, 300));

describe('what cannot be drawn', () => {
	beforeEach(() => {
		vi.mocked(renderInBrowser).mockReset().mockResolvedValue({ status: 'failed', phase: 'load' });
	});

	it('is asked for once', async () => {
		const draw = drawer(options);
		expect(await draw('```rust\n1\n```')).toBe('');
		expect(draw('```rust\n1\n```')).toBe('');
		expect(renderInBrowser).toHaveBeenCalledTimes(1);
	});

	it('is asked for again when the editor opens again after it closed too soon', async () => {
		vi.mocked(renderInBrowser).mockResolvedValue({ status: 'aborted' });
		const draw = drawer(options);
		await draw('| a |');
		await draw('| a |');
		expect(renderInBrowser).toHaveBeenCalledTimes(2);
	});

	it('is not drawn again and again in the editor', async () => {
		let view: EditorView | undefined;
		await render(NoteEditor, {
			value: '```rust\nlet a = 1;\n```\n\n```js\n2\n```\n\n| a |\n| - |\n| b |',
			label: 'Note text',
			get view() {
				return view;
			},
			set view(next) {
				view = next;
			}
		});
		await expect.poll(() => view).toBeDefined();
		await settle();
		expect(renderInBrowser).toHaveBeenCalledTimes(3);
		expect(view?.contentDOM.innerText).toContain('| a |');
	});
});

it('code is readable while it is drawn', async () => {
	vi.mocked(renderInBrowser)
		.mockReset()
		.mockReturnValue(new Promise(() => {}));
	let view: EditorView | undefined;
	await render(NoteEditor, {
		value: 'Antes\n\n```js\nlet a = 1;\n```',
		label: 'Note text',
		get view() {
			return view;
		},
		set view(next) {
			view = next;
		}
	});
	await expect
		.poll(() => view?.contentDOM.querySelector('.cm-drawn')?.textContent)
		.toBe('let a = 1;');
	expect(renderInBrowser).toHaveBeenCalled();
});
