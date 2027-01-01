import { syntaxTreeAvailable } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../routes/layout.css';
import NoteEditor from '#lib/components/notes/NoteEditor.svelte';
import { renderInBrowser } from '#lib/markdown/browser/render-in-browser.ts';
import { NO_CONTEXT } from '#lib/markdown/render-data.ts';
import { rendererWords } from '#lib/markdown/words.ts';

/** Room for a draw on a busy machine. */
const SLOW = { timeout: 5_000 };

/**
 * The first render with math and code makes Vite prepare those parts, and it lists Prism's
 * languages in a process of its own: seconds on a busy machine, so no test waits for it.
 */
beforeAll(() => renderAfterDraws('$x$\n\n```js\nlet a;\n```'), 60_000);

/**
 * Renders a text after every draw asked for before it: the renderer takes one at a time. A
 * Mermaid diagram is drawn later still.
 */
async function renderAfterDraws(content: string) {
	const { status } = await renderInBrowser({
		content,
		context: NO_CONTEXT,
		words: { words: rendererWords(), missingLabel: '' }
	});
	expect(status).toBe('rendered');
}

/** Opens a text in the editor of a note and waits for what the reader draws. */
async function open(value: string) {
	const props = $state({ value, label: 'Note text', view: undefined as EditorView | undefined });
	await render(NoteEditor, {
		get value() {
			return props.value;
		},
		set value(next) {
			props.value = next;
		},
		label: props.label,
		get view() {
			return props.view;
		},
		set view(next) {
			props.view = next;
		}
	});
	await expect.element(page.getByRole('textbox', { name: 'Note text' })).toBeInTheDocument();
	const view = () => {
		if (!props.view) throw new Error('The editor is not open.');
		return props.view;
	};
	// What is read or drawn later moves the lines, and a click would land on another one.
	scrollTo(0, 0);
	await expect.poll(() => syntaxTreeAvailable(view().state, view().viewport.to), SLOW).toBe(true);
	await renderAfterDraws('');
	await new Promise(requestAnimationFrame);
	return {
		/** The text the person sees: no hidden mark is in it. */
		seen: () =>
			[...view().contentDOM.children]
				.map((line) => (line as HTMLElement).innerText.replace(/[\u200b\n]/g, ''))
				.filter((line) => line.trim())
				.join('\n'),
		markdown: () => props.value,
		find: (selector: string) => view().contentDOM.querySelector<HTMLElement>(selector),
		/** A click in the middle of the words `text`, wherever they are in a line. */
		click: async (text: string) => {
			const area = view().contentDOM;
			const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
			while (walker.nextNode()) {
				const at = (walker.currentNode.nodeValue ?? '').indexOf(text);
				if (at === -1) continue;
				const range = document.createRange();
				range.setStart(walker.currentNode, at);
				range.setEnd(walker.currentNode, at + text.length);
				const words = range.getBoundingClientRect();
				const box = area.getBoundingClientRect();
				const x = words.left + words.width / 2 - box.left;
				const y = words.top + words.height / 2 - box.top;
				await userEvent.click(page.elementLocator(area), { position: { x, y } });
				return;
			}
			throw new Error(`"${text}" is not in the editor.`);
		},
		/** Puts another text in place, as a page does after a conflict. */
		replace: (next: string) => {
			props.value = next;
		},
		shownAsWritten: () => view().state.doc.toString() === props.value,
		press: async (keys: string) => {
			view().focus();
			await userEvent.keyboard(keys);
		},
		/** The median time of a key, which a pause of the machine does not move, and the longest. */
		keyTimes: async () => {
			view().focus();
			const times: number[] = [];
			for (const key of 'abcdefghi') {
				const start = performance.now();
				await userEvent.keyboard(key);
				times.push(performance.now() - start);
			}
			times.sort((a, b) => a - b);
			return { median: times[4], longest: times[8] };
		},
		cursorAt: (pos: number) => view().dispatch({ selection: { anchor: pos } }),
		/** Another text, and `typed` written at `at`, as someone writes. */
		write: (text: string, at: number, typed: string) => {
			const { length } = view().state.doc;
			view().dispatch({ changes: { from: 0, to: length, insert: text }, userEvent: 'input' });
			view().dispatch({
				changes: { from: at, insert: typed },
				selection: { anchor: at },
				userEvent: 'input'
			});
			view().dispatch({ selection: { anchor: view().state.doc.length } });
		},
		cursor: () => view().state.selection.main.head,
		scrollTo: (pos: number) =>
			view().dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'start' }) })
	};
}

describe('a note in the editor', () => {
	it('opens without its marks, as the reader shows it', async () => {
		const editor = await open(
			'## Obras\n\nUm **forte**, *leve*, `código`, ==marca==, [[Plano|o plano]] e [o site](https://example.org).\n\n- Um\n- Dois\n\n> Citação'
		);
		expect(editor.seen()).toBe(
			'Obras\nUm forte, leve, código, marca, o plano e o site.\nUm\nDois\nCitação'
		);
		for (const tag of ['strong', 'em', 'code', 'mark', 'a'])
			expect(editor.find(tag)).not.toBeNull();
	});

	it.each([
		['forte', 'Um **forte** e leve fim'],
		['leve', 'Um forte e *leve* fim'],
		['fim', 'Um forte e leve fim']
	])('a click on "%s" shows the marks of that part and of no other', async (word, seen) => {
		const editor = await open('Antes\n\nUm **forte** e *leve* fim');
		await editor.click(word);
		await expect.poll(editor.seen).toBe(`Antes\n${seen}`);
		expect(editor.markdown()).toBe('Antes\n\nUm **forte** e *leve* fim');
	});

	it('a click on a heading shows its ##, and leaving it hides them', async () => {
		const editor = await open('Antes\n\n## Obras\n\nDepois');
		await editor.click('Obras');
		await expect.poll(editor.seen).toBe('Antes\n## Obras\nDepois');
		await editor.click('Depois');
		await expect.poll(editor.seen).toBe('Antes\nObras\nDepois');
	});

	it('a click on a link shows where it goes and does not follow it', async () => {
		const editor = await open('Antes\n\nVer [o site](https://example.org) e [[Plano]]');
		await editor.click('o site');
		await expect.poll(editor.seen).toBe('Antes\nVer [o site](https://example.org) e Plano');
		await editor.click('Plano');
		await expect.poll(editor.seen).toBe('Antes\nVer o site e [[Plano]]');
	});

	it('draws a table, and a click on a cell puts the cursor in it in the markdown', async () => {
		const table = '| Um | Dois |\n| --- | --- |\n| a | alfa |\n| b | beta |';
		const editor = await open(`Antes\n\n${table}\n\nDepois`);
		await expect.poll(() => editor.find('td'), SLOW).not.toBeNull();
		await editor.click('beta');
		await expect.poll(editor.seen).toBe(`Antes\n${table}\nDepois`);
		await userEvent.keyboard('X');
		expect(editor.markdown().replace('X', '')).toBe(`Antes\n\n${table}\n\nDepois`);
		expect(editor.markdown().split('\n').at(-3)).toMatch(/^\| b \| b?e?t?a?X/);
		await editor.click('Depois');
		await expect.poll(() => editor.find('td'), SLOW).not.toBeNull();
	});

	it('the arrows go into a drawn block from both sides', async () => {
		const editor = await open('Antes\n\n$$\nx^2\n$$\n\nDepois');
		await expect.poll(() => editor.find('math'), SLOW).not.toBeNull();
		await editor.click('Antes');
		await userEvent.keyboard('{ArrowDown}{ArrowDown}');
		await expect.poll(() => editor.find('math')).toBeNull();
		expect(editor.cursor()).toBe(7);
		await editor.click('Depois');
		await userEvent.keyboard('{ArrowUp}{ArrowUp}');
		expect(editor.cursor()).toBe(14);
	});

	it('shows the fences of a code block while the cursor is in it', async () => {
		const editor = await open('Antes\n\n```js\nlet a = 1;\n```\n\nDepois');
		expect(editor.seen()).toBe('Antes\nlet a = 1;\nDepois');
		await expect.poll(() => editor.find('.token.keyword')?.textContent, SLOW).toBe('let');
		await editor.click('let');
		await expect.poll(editor.seen).toBe('Antes\n```js\nlet a = 1;\n```\nDepois');
	});

	it('keeps a long line of code in one line, as the reader does', async () => {
		const editor = await open(`Antes\n\n    ${'palavra '.repeat(80)}\n\nDepois`);
		await expect.poll(() => editor.find('.cm-drawn pre'), SLOW).not.toBeNull();
		expect(editor.find('pre')?.getBoundingClientRect().height).toBeLessThan(80);
	});

	it('reads an entity and a <br> as the reader does', async () => {
		const editor = await open('Um &amp; dois<br>três\n\nFim');
		expect(editor.find('br')).not.toBeNull();
		expect(editor.seen()).toBe('Um & doistrês\nFim');
		await editor.click('dois');
		await editor.press('{Home}{ArrowRight}{ArrowRight}{ArrowRight}');
		await expect.poll(editor.seen).toMatch(/^Um &amp; dois/);
	});

	it('checks a task with a click on its box, and changes nothing else', async () => {
		const editor = await open('- [ ] Um\n  - [x] Dois\n- [ ] Três');
		const boxes = page.getByRole('checkbox');
		await userEvent.click(boxes.nth(1));
		await userEvent.click(boxes.nth(2));
		expect(editor.markdown()).toBe('- [ ] Um\n  - [ ] Dois\n- [x] Três');
	});

	it('checks a task in a list the reader draws whole', async () => {
		const editor = await open('- [ ] Um\n\n  ```\n  a\n  ```\n\n- [ ] Dois\n\nDepois');
		await expect.poll(() => editor.find('.cm-drawn input'), SLOW).not.toBeNull();
		await userEvent.click(page.getByRole('checkbox').nth(1));
		expect(editor.markdown()).toBe('- [ ] Um\n\n  ```\n  a\n  ```\n\n- [x] Dois\n\nDepois');
	});

	it('keeps the front matter to one line that opens it', async () => {
		const editor = await open('---\ntags: [casa]\n---\n\nTexto');
		expect(editor.seen()).toBe('Properties\nTexto');
		await userEvent.click(page.getByRole('button', { name: 'Properties' }));
		await expect.poll(editor.seen).toBe('---\ntags: [casa]\n---\nTexto');
	});

	it('shows the markdown of a block the reader has nothing to show for', async () => {
		const editor = await open('Antes\n\n<!-- escondido -->\n\n<div></div>\n\nDepois');
		await expect.poll(editor.seen).toBe('Antes\n<!-- escondido -->\n<div></div>\nDepois');
	});

	it.each([
		['a formula', 'Soma $a +\nb$ fim'],
		['a formula with two dollars', 'Soma $$a\nb$$ fim'],
		['prices', 'Custa US$5 por mês\ne em Hong Kong HK$ 40.'],
		['the address of a link', '[o site](\nhttps://example.org) fim'],
		['the title of a link', '[o site](https://example.org\n"titulo") fim'],
		['the label of a link', '[o site][o\nref] fim\n\n[o ref]: https://example.org'],
		['the words of an image', '![duas\nlinhas](https://example.org/a.png) fim'],
		['bold', 'Um **forte\nem duas** fim'],
		['a tag', 'Um <b>forte\nem duas</b> fim'],
		['a comment', 'Um %%nada\naqui%% fim']
	])('%s over two lines opens, and what is typed stays where it was typed', async (_, text) => {
		const opened = await open(`Antes\n\n${text}\n\nDepois`);
		await opened.click('Depois');
		await userEvent.keyboard('{End} de tudo{Enter}Mais');
		expect(opened.markdown()).toBe(`Antes\n\n${text}\n\nDepois de tudo\nMais`);
	});

	it('markdown over two lines typed in an open editor does not move the text', async () => {
		const editor = await open('Antes');
		const typed = ['Soma $a +', 'b$ e ![alt', 'x](https://e.org/a.png) e mais', '', 'Novo'];
		editor.cursorAt(5);
		await editor.press(`{Enter}${typed.join('{Enter}').replace(/\[/g, '[[')}`);
		await userEvent.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}{Home}Z');
		expect(editor.markdown().replace('Z', '')).toBe(`Antes\n${typed.join('\n')}`);
		expect(editor.shownAsWritten()).toBe(true);
	});

	it('takes any mix of markdown without losing a letter', async () => {
		const parts = [
			...['**', '*', '`', '==', '~~', '$', '$$', '%%', '[[', ']]', '![', '[', '](', ')', '|'],
			...['\n', '\n', '\n\n', '\n- ', '\n  - ', '\n- - ', '\n1. ', '\n> ', '\n> [!note]- ', '\n# '],
			...[
				'\n```\n',
				'\n$$\n',
				'\n---\n',
				'\n| a | b |\n| - | - |\n',
				'- [ ] ',
				'<b>',
				'</b>',
				'[^1]'
			],
			...['um', ' dois ', 'três', ' ']
		];
		// The same numbers at each run.
		let seed = 7;
		const pick = (of: number) => (seed = (seed * 48271) % 2147483647) % of;
		const editor = await open('');
		const errors: unknown[] = [];
		const log = console.error;
		console.error = (...said: unknown[]) => errors.push(said);
		try {
			for (let note = 0; note < 400; note++) {
				const text = Array.from({ length: 4 + pick(20) }, () => parts[pick(parts.length)]).join('');
				editor.write(text, pick(text.length + 1), parts[pick(parts.length)]);
				expect(editor.shownAsWritten()).toBe(true);
			}
		} finally {
			console.error = log;
		}
		expect(errors).toEqual([]);
	});

	it('a nested list in the first line has its marks and its text', async () => {
		const editor = await open('- - Um\n\nDepois **forte**');
		expect(editor.seen()).toBe('Um\nDepois forte');
	});

	it.each(['# Título\n\nTexto', '- Um\n- Dois', '- [ ] Um', '> Citação', '1. Um'])(
		'the first key in %j does not break its marks',
		async (text) => {
			const editor = await open(text);
			await editor.press('O ');
			expect(editor.markdown()).toBe(text.replace(/[TUC]/, (letter) => `O ${letter}`));
		}
	);

	it('a text put in place has the cursor in its first words', async () => {
		const editor = await open('Antes');
		editor.replace('---\ntags: [casa]\n---\n\n# Obras');
		await expect.poll(editor.seen).toBe('Properties\nObras');
		await editor.press('X');
		expect(editor.markdown()).toBe('---\ntags: [casa]\n---\n\n# XObras');
	});

	it('keeps the line ends of a text nobody writes in', async () => {
		const editor = await open('# Um\r\n\r\nDois\r\n');
		editor.cursorAt(5);
		expect(editor.markdown()).toBe('# Um\r\n\r\nDois\r\n');
	});

	it('reads the front matter as no markdown', async () => {
		const editor = await open('---\nnota: |\n  ```\n---\n\n## Obras\n\nUm **forte**');
		expect(editor.seen()).toBe('Properties\nObras\nUm forte');
	});

	it('the arrows stop at a rule', async () => {
		const editor = await open('Antes\n\n---\n\nDepois');
		editor.cursorAt(0);
		await editor.press('{ArrowDown}{ArrowDown}');
		await expect.poll(editor.seen).toBe('Antes\n---\nDepois');
	});

	it('a box in a drawn list writes in its own task', async () => {
		const list = '- [ ] Um\n\n  ```\n  - [ ] falso\n  ```\n\n- [ ] Dois';
		const editor = await open(`${list}\n\nDepois`);
		await expect.poll(() => editor.find('.cm-drawn input'), SLOW).not.toBeNull();
		await userEvent.click(page.getByRole('checkbox').nth(1));
		expect(editor.markdown()).toBe(`${list.replace('[ ] Dois', '[x] Dois')}\n\nDepois`);
	});

	it.each([
		'> [!todo]+ Lista\n> - [ ]\n> - [ ] Um\n> 2. [ ] Dois',
		'> [!todo]+ Lista\n> %%\n> - [ ] Velha\n> %%\n>\n> - [ ] Um\n> 2. [ ] Dois'
	])('a box that is no sure task of the text opens the markdown: %j', async (text) => {
		const editor = await open(`${text}\n\nDepois`);
		await expect.poll(() => editor.find('.cm-drawn input'), SLOW).not.toBeNull();
		await userEvent.click(page.getByRole('checkbox').last());
		expect(editor.markdown()).toBe(`${text}\n\nDepois`);
		await expect.poll(editor.seen).toContain('- [ ] Um');
	});

	it('checks a drawn task whose words have marks and links', async () => {
		const text =
			'- [ ] Um **forte** com [[Casa|a casa]], `x` e\n  [o site](https://example.org)\n\n  ```\n  a\n  ```\n- [ ] Dois #obra';
		const editor = await open(text);
		await expect.poll(() => editor.find('.cm-drawn input'), SLOW).not.toBeNull();
		await userEvent.click(page.getByRole('checkbox').first());
		expect(editor.markdown()).toBe(text.replace('[ ]', '[x]'));
	});

	it.each([
		['    um\n    dois\n    tres', 'dois'],
		['\tum\n\tdois', 'dois'],
		['```python\nthon\n```', 'thon'],
		['- a\n\n  ```\n  um\n  dois\n  ```', 'dois'],
		['> ```js\n> let um;\n> dois;\n> ```', 'dois']
	])('a click in drawn code goes to that word: %j', async (text, word) => {
		const editor = await open(`Antes\n\n${text}`);
		await expect.poll(() => editor.find('.cm-drawn pre'), SLOW).not.toBeNull();
		await editor.click(word);
		const at = `Antes\n\n${text}`.lastIndexOf(word);
		expect(editor.cursor()).toBeGreaterThan(at);
		expect(editor.cursor()).toBeLessThan(at + word.length);
	});

	it('a click in the second block of code of a list is not taken for the text between them', async () => {
		const text = 'Antes\n\n- ```\n  um\n  ```\n  dois\n\n  ```\n  dois\n  ```';
		const editor = await open(text);
		await expect.poll(() => editor.find('.cm-drawn pre + p + pre'), SLOW).not.toBeNull();
		const word = editor.find('.cm-drawn pre + p + pre code')?.getBoundingClientRect();
		editor.find('.cm-drawn pre + p + pre code')?.dispatchEvent(
			new MouseEvent('mousedown', {
				bubbles: true,
				cancelable: true,
				clientX: (word?.left ?? 0) + 12,
				clientY: (word?.top ?? 0) + 8
			})
		);
		expect(editor.cursor()).toBeGreaterThan(text.lastIndexOf('dois'));
	});

	it('a click on the link of an image edits it', async () => {
		const editor = await open('Antes\n\nVer ![alt](https://example.org/a.png)');
		await expect.poll(() => editor.find('.cm-drawn-inline a'), SLOW).not.toBeNull();
		const link = editor.find('.cm-drawn-inline a') as HTMLElement;
		expect(link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))).toBe(
			false
		);
	});

	it('a line never breaks between a word with marks and its comma', async () => {
		const words = ['`um`', '==dois==', '**três**', '*quatro*', '[[Plano|cinco]]', '~~seis~~'];
		words.push('[sete](https://example.org)', '<b>oito</b>', 'e &amp;', 'nota[^1]');
		const editor = await open(`Antes\n\n${words.join(', ')}, fim`);
		const line = editor.find('.cm-line:last-child') as HTMLElement;
		expect(line.textContent).toMatch(/, fim$/);
		for (let width = 120; width < 420; width += 3) {
			line.style.width = `${width}px`;
			const lefts: string[] = [];
			const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
			while (walker.nextNode()) {
				if (!walker.currentNode.nodeValue?.startsWith(',')) continue;
				const range = document.createRange();
				range.setStart(walker.currentNode, 0);
				range.setEnd(walker.currentNode, 1);
				if (range.getBoundingClientRect().left < line.getBoundingClientRect().left + 1) {
					lefts.push(walker.currentNode.nodeValue);
				}
			}
			expect(lefts, `${width} px`).toEqual([]);
		}
	});

	it('words in a tag that opened far above keep its look', async () => {
		const editor = await open(`Antes\n\n<mark>um\n${'linha\n'.repeat(400)}fim</mark>`);
		editor.scrollTo(1500);
		await expect.poll(() => editor.seen().includes('Antes\nlinha')).toBe(true);
		expect(editor.find('.cm-line mark')?.textContent).toBe('linha');
	});

	it('names a task by its words', async () => {
		await open('- [ ] Ver **o** [[Plano|plano]]');
		await expect.element(page.getByRole('checkbox', { name: 'Ver o plano' })).toBeVisible();
	});

	it('stays quick with thousands of tags in a paragraph', async () => {
		const editor = await open(`Antes\n\n${'<kbd>Ctrl</kbd> <b> '.repeat(2_000)}`);
		editor.cursorAt(5);
		// About 60 ms on a free machine, and 700 ms for the first key.
		const { median, longest } = await editor.keyTimes();
		expect(median).toBeLessThan(500);
		expect(longest).toBeLessThan(5_000);
	});

	it('stays quick to type in with a note of 250 KB', async () => {
		const part =
			'## Parte\n\nUm **forte** e [[Plano]].\n\n- Um\n  - Dois\n- [ ] Três\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n';
		const editor = await open(part.repeat(Math.floor(250_000 / part.length)));
		editor.cursorAt(part.length * 20 + 12);
		// About 25 ms on a free machine.
		const { median, longest } = await editor.keyTimes();
		expect(median).toBeLessThan(100);
		expect(longest).toBeLessThan(5_000);
	});
});
