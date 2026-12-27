import { syntaxTree } from '@codemirror/language';
import { WidgetType, type EditorView } from '@codemirror/view';
import { watchWideBlocks } from '#lib/markdown/wide-blocks.ts';
import { lettersOf, plainWords } from './lead-title.ts';
import type { Draw } from './draw.ts';

/** What the live preview puts in the place of markdown (decision 0170). */

function element<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	className = '',
	text = ''
): HTMLElementTagNameMap[K] {
	const el = document.createElement(tag);
	if (className) el.className = className;
	if (text) el.textContent = text;
	return el;
}

/** Words the note does not have, or has in another form: a bullet, a footnote's number. */
export class Words extends WidgetType {
	readonly text: string;
	readonly className: string;
	readonly tag: 'span' | 'sup';
	constructor(text: string, className: string, tag: 'span' | 'sup' = 'span') {
		super();
		this.text = text;
		this.className = className;
		this.tag = tag;
	}
	override eq(other: Words): boolean {
		return other.text === this.text && other.className === this.className && other.tag === this.tag;
	}
	toDOM(): HTMLElement {
		return element(this.tag, this.className, this.text);
	}
	override ignoreEvent(): boolean {
		return false;
	}
}

/** `<br>`, which breaks the line in the reader. */
export class LineBreak extends WidgetType {
	override eq(): boolean {
		return true;
	}
	toDOM(): HTMLElement {
		const holder = element('span');
		holder.append(element('br'));
		return holder;
	}
	override ignoreEvent(): boolean {
		return false;
	}
}

/** The disc of a list as the browser draws it for the reader, which no letter has the size of. */
export class Bullet extends WidgetType {
	override eq(): boolean {
		return true;
	}
	toDOM(): HTMLElement {
		const holder = element('span', 'cm-marker cm-bullet');
		holder.append(element('span', '', '\u200b'));
		return holder;
	}
	override ignoreEvent(): boolean {
		return false;
	}
}

/** The space over a box: a line's own would be inside its border. */
export class Space extends WidgetType {
	readonly height: string;
	constructor(height: string) {
		super();
		this.height = height;
	}
	override eq(other: Space): boolean {
		return other.height === this.height;
	}
	toDOM(): HTMLElement {
		const space = element('div');
		space.style.height = this.height;
		return space;
	}
	override ignoreEvent(): boolean {
		return false;
	}
}

/** A click that opens a link: with Ctrl, or with ⌘ where Ctrl and a click open a menu. */
export function opensLink(event: MouseEvent): boolean {
	const apple = /Mac|iPhone|iPad/.test(navigator.platform);
	return event.button === 0 && (apple ? event.metaKey : event.ctrlKey);
}

/** The code of a block without its colours, for the moment before it is drawn. */
function plainCode(source: string): HTMLElement | null {
	const fenced = /^[ \t]*(`{3,}|~{3,})[^\n]*\n([^]*?)(?:\n[ \t]*\1[`~]*[ \t]*)?$/.exec(source);
	const code = fenced ? fenced[2] : /^(?: {4}|\t)/.test(source) ? source : null;
	if (code === null) return null;
	const pre = element('pre');
	pre.append(element('code', '', fenced ? code : code.replace(/^(?: {1,4}|\t)/gm, '')));
	return pre;
}

/** Where a link drawn by the reader goes, when it is a page or a mail address; else null. */
export function linkAddress(link: Element): string | null {
	// A link in a diagram is SVG's, whose `href` is not text.
	const written =
		link.getAttribute('href') ?? link.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
	if (!written) return null;
	const address = URL.parse(written, document.baseURI);
	return address && /^(?:https?|mailto):$/.test(address.protocol) ? address.href : null;
}

/** A task's box. It writes the mark between the brackets and leaves the cursor where it is. */
export class Checkbox extends WidgetType {
	readonly checked: boolean;
	readonly label: string;
	constructor(checked: boolean, label: string) {
		super();
		this.checked = checked;
		this.label = label;
	}
	override eq(other: Checkbox): boolean {
		return other.checked === this.checked && other.label === this.label;
	}
	toDOM(view: EditorView): HTMLElement {
		const box = element('input', 'cm-task');
		box.type = 'checkbox';
		box.checked = this.checked;
		// Tab leaves the text; in it, the keyboard writes the mark.
		box.tabIndex = -1;
		box.setAttribute('aria-label', this.label);
		box.addEventListener('change', () => toggleTask(view, view.posAtDOM(box)));
		const holder = element('span', 'cm-marker cm-task-place');
		holder.append(box);
		holder.addEventListener('mousedown', (event) => event.preventDefault());
		// On a phone a finger's width around the box is the box too (`editor.css`).
		holder.addEventListener('click', (event) => {
			if (event.target === holder) box.click();
		});
		return holder;
	}
}

/** Checks or clears the first task from `pos` on. */
export function toggleTask(view: EditorView, pos: number): void {
	const line = view.state.doc.lineAt(pos);
	const found = /\[([^\]\n])\]/.exec(line.text.slice(pos - line.from));
	if (!found) return;
	const at = pos + found.index + 1;
	view.dispatch({ changes: { from: at, to: at + 1, insert: found[1] === ' ' ? 'x' : ' ' } });
}

/** The front matter, which the reader keeps off the text: one line that opens it. */
export class Properties extends WidgetType {
	readonly label: string;
	constructor(label: string) {
		super();
		this.label = label;
	}
	override eq(other: Properties): boolean {
		return other.label === this.label;
	}
	toDOM(view: EditorView): HTMLElement {
		const holder = element('div', 'cm-properties');
		const button = element('button', '', this.label);
		button.type = 'button';
		button.addEventListener('mousedown', (event) => event.preventDefault());
		button.addEventListener('click', () => {
			view.dispatch({ selection: { anchor: Math.min(4, view.state.doc.length) } });
			view.focus();
		});
		holder.append(button);
		return holder;
	}
	override get estimatedHeight(): number {
		return 44;
	}
}

/** A part of the page that stands between two lines, kept as it is. */
export class Holder extends WidgetType {
	readonly content: HTMLElement;
	constructor(content: HTMLElement) {
		super();
		this.content = content;
	}
	override eq(other: Holder): boolean {
		return other.content === this.content;
	}
	toDOM(): HTMLElement {
		return this.content;
	}
}

/** Heights of what was drawn, so the page does not jump while it is drawn again. */
const heights = new Map<string, number>();

/** A formula or an image inside a line, drawn as the reader draws it. */
export class DrawnInline extends WidgetType {
	readonly source: string;
	readonly draw: Draw;
	constructor(source: string, draw: Draw) {
		super();
		this.source = source;
		this.draw = draw;
	}
	override eq(other: DrawnInline): boolean {
		return other.source === this.source;
	}
	toDOM(view: EditorView): HTMLElement {
		const holder = element('span', 'cm-drawn-inline', this.source);
		const show = (html: string) => {
			if (!html) return;
			holder.innerHTML = html;
			const only = holder.firstElementChild;
			if (holder.children.length === 1 && only?.tagName === 'P') {
				holder.replaceChildren(...only.childNodes);
			}
			for (const link of holder.querySelectorAll('a')) link.tabIndex = -1;
		};
		// A click alone edits the link of an image, as any other.
		holder.addEventListener('click', (event) => event.preventDefault());
		const html = this.draw(this.source);
		if (typeof html === 'string') show(html);
		else void html.then(show).then(() => view.requestMeasure());
		return holder;
	}
	override ignoreEvent(): boolean {
		return false;
	}
}

/** The boxes of the block's own tasks: those of a note embedded in it are not in this text. */
const ownBoxes = (holder: HTMLElement) =>
	[...holder.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].filter(
		(box) => !box.closest('.note-embed')
	);

interface Task {
	/** Where its box is in the text. */
	at: number;
	checked: boolean;
	/** The letters and digits of its words. */
	words: string;
}

/** The tasks between `from` and `to`, as the text has them. */
function tasksIn(view: EditorView, from: number, to: number): Task[] {
	const { doc } = view.state;
	const found: Task[] = [];
	syntaxTree(view.state).iterate({
		from,
		to,
		enter: ({ name, to: end, node }) => {
			if (name !== 'ListMark') return;
			const rest = doc.sliceString(end, doc.lineAt(end).to);
			const box = /^[ \t]+(?=\[[^\]\n]\](?:[ \t]|$))/.exec(rest);
			if (!box) return;
			const at = end + box[0].length;
			const last = Math.max(node.nextSibling?.to ?? 0, at + 3);
			found.push({
				at,
				checked: rest[box[0].length + 1] !== ' ',
				words: lettersOf(plainWords(doc.sliceString(at + 3, last)))
			});
		}
	});
	return found;
}

/** Whether a box the reader drew is that task's: its state and its words are the same. */
function isBoxOf(box: HTMLInputElement, task: Task): boolean {
	const words = (box.closest('label, p, li') ?? box).cloneNode(true) as Element;
	for (const other of words.querySelectorAll('.sr-only, ul, ol, pre, blockquote, table')) {
		other.remove();
	}
	return box.checked === task.checked && lettersOf(words.textContent ?? '') === task.words;
}

/** The text at a point of the page, and the place in it. */
function textAt(x: number, y: number): [node: Node | null, offset: number] {
	if ('caretPositionFromPoint' in document) {
		const at = document.caretPositionFromPoint(x, y);
		return [at?.offsetNode ?? null, at?.offset ?? 0];
	}
	// Safari before 18.4.
	const range = (document as Document).caretRangeFromPoint(x, y);
	return [range?.startContainer ?? null, range?.startOffset ?? 0];
}

const FENCE_LINE = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)*(?:`{3,}|~{3,})/;

/**
 * Where in the markdown a place of a drawn block of code is: `offset` letters into its text. The
 * lines are those of the text, with what stands before them there. null when they are not.
 */
function codeAt(source: string, code: Element, all: Element[], offset: number): number | null {
	const written = source.split('\n');
	let next = 0;
	for (const one of all) {
		const shown = (one.textContent ?? '').replace(/\n$/, '').split('\n');
		const first = written.findIndex((line, i) => {
			if (i < next || !shown.every((text, n) => written[i + n]?.endsWith(text))) return false;
			const before = line.slice(0, line.length - shown[0].length);
			return (i > 0 && FENCE_LINE.test(written[i - 1])) || /(?: {4}|\t)$/.test(before);
		});
		if (first === -1) return null;
		if (one === code) {
			const above = shown.join('\n').slice(0, offset).split('\n');
			const line = first + above.length - 1;
			const start = written.slice(0, line).reduce((sum, { length }) => sum + length + 1, 0);
			const lead = written[line].length - shown[above.length - 1].length;
			return start + lead + (above.at(-1)?.length ?? 0);
		}
		// Past the fence that closes it, which would pass for one that opens.
		next = first + shown.length + (FENCE_LINE.test(written[first - 1] ?? '') ? 2 : 0);
	}
	return null;
}

const watched = new WeakMap<HTMLElement, () => void>();

/** A block the reader draws (a table, a diagram). A press on it goes to its markdown. */
export class DrawnBlock extends WidgetType {
	readonly source: string;
	/** The space above it, when no blank line gives it. */
	readonly top: string;
	readonly draw: Draw;
	constructor(source: string, top: string, draw: Draw) {
		super();
		this.source = source;
		this.top = top;
		this.draw = draw;
	}
	override eq(other: DrawnBlock): boolean {
		return other.source === this.source && other.top === this.top;
	}
	override get estimatedHeight(): number {
		return heights.get(this.source) ?? this.source.split('\n').length * 26;
	}
	toDOM(view: EditorView): HTMLElement {
		const { source } = this;
		const holder = element('div', 'cm-drawn');
		if (this.top) holder.style.paddingTop = this.top;
		const show = (html: string) => {
			if (html) holder.innerHTML = html;
			// Nothing to see (a comment, a tag alone): its markdown, so it can be found.
			if (!holder.textContent?.trim() && !holder.querySelector('svg, math, hr, input')) {
				holder.replaceChildren(plainCode(source) ?? element('div', 'cm-source', source));
			}
			for (const box of ownBoxes(holder)) {
				box.disabled = false;
				box.tabIndex = -1;
			}
			for (const link of holder.querySelectorAll('a')) link.tabIndex = -1;
			watched.get(holder)?.();
			if (holder.querySelector('pre, .table-scroll, .mermaid-diagram')) {
				watched.set(holder, watchWideBlocks(holder).stop);
			}
		};
		const measured = () =>
			view.requestMeasure({
				read: () => holder.offsetHeight,
				write: (height) => {
					if (height) heights.set(source, height);
				}
			});
		const html = this.draw(source);
		if (typeof html === 'string') {
			show(html);
			measured();
		} else {
			const code = plainCode(source);
			if (code) holder.append(code);
			else holder.style.minHeight = `${this.estimatedHeight}px`;
			void html.then((text) => {
				holder.style.minHeight = '';
				show(text);
				measured();
			});
		}
		holder.addEventListener('mousedown', (event) => this.#press(event, view, holder));
		// The links are part of what a press edits; Ctrl and a click opens them.
		holder.addEventListener('click', (event) => {
			const target = event.target as Element;
			if (target.closest('input')) return;
			event.preventDefault();
		});
		return holder;
	}

	override destroy(holder: HTMLElement): void {
		watched.get(holder)?.();
		watched.delete(holder);
	}

	#press(event: MouseEvent, view: EditorView, holder: HTMLElement): void {
		if (event.button !== 0) return;
		const target = event.target as Element;
		// The scrollbar of a wide block scrolls it.
		if (target.matches('pre, .table-scroll, .mermaid-diagram')) {
			const inner = target.getBoundingClientRect().top + target.clientTop + target.clientHeight;
			if (target.scrollWidth > target.clientWidth && event.clientY > inner) return;
		}
		const start = view.posAtDOM(holder);
		event.preventDefault();
		if (target instanceof HTMLInputElement) {
			const boxes = ownBoxes(holder);
			const tasks = tasksIn(view, start, start + this.source.length);
			const task = tasks[boxes.indexOf(target)];
			// The reader's parser and the editor's can disagree on what is a task. Unless every box is
			// a task of the text, nothing is written: the block shows its markdown.
			const sure = tasks.length === boxes.length && tasks.every((t, i) => isBoxOf(boxes[i], t));
			if (sure && task) toggleTask(view, task.at);
			else view.dispatch({ selection: { anchor: start } });
			return;
		}
		const link = target.closest('a');
		if (link && opensLink(event)) {
			const address = linkAddress(link);
			if (address) window.open(address, '_blank', 'noopener,noreferrer');
			return;
		}
		view.dispatch({ selection: { anchor: start + this.#sourceAt(event, holder) } });
		view.focus();
	}

	/** Where in the markdown the pressed words are: the same words, counted from the start. */
	#sourceAt(event: MouseEvent, holder: HTMLElement): number {
		const { source } = this;
		const [node, offset] = textAt(event.clientX, event.clientY);
		const last = source.length;
		if (!node || node.nodeType !== Node.TEXT_NODE || !holder.contains(node)) {
			// A drawing without text to find: the line under the one that opens it.
			const second = source.indexOf('\n') + 1;
			return second > 0 && second < last ? second : 0;
		}
		const code = node.parentElement?.closest('pre code');
		if (code) {
			const before = document.createRange();
			before.setStart(code, 0);
			before.setEnd(node, offset);
			const all = [...holder.querySelectorAll('pre code')].filter(
				(one) => !one.closest('.note-embed')
			);
			const at = codeAt(source, code, all, before.toString().length);
			if (at !== null) return at;
		}
		const words = (node.nodeValue ?? '').trim();
		const inside = Math.max(0, offset - (node.nodeValue ?? '').search(/\S|$/));
		if (!words) return 0;
		let earlier = 0;
		const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
		while (walker.nextNode() && walker.currentNode !== node) {
			earlier += (walker.currentNode.nodeValue ?? '').split(words).length - 1;
		}
		let found = -1;
		for (let n = 0; n <= earlier; n++) {
			const next = source.indexOf(words, found + 1);
			if (next === -1) break;
			found = next;
		}
		return found === -1 ? 0 : Math.min(last, found + inside);
	}
}
