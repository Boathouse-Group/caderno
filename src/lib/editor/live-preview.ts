import { syntaxTree } from '@codemirror/language';
import {
	Prec,
	RangeSet,
	StateEffect,
	StateField,
	type EditorState,
	type Extension,
	type Range,
	type Text
} from '@codemirror/state';
import {
	Decoration,
	EditorView,
	ViewPlugin,
	keymap,
	type DecorationSet,
	type ViewUpdate
} from '@codemirror/view';
import { CALLOUT, NOTE_LINK, calloutKind, titleCase } from '#lib/markdown/obsidian.ts';
import type { Draw } from './draw.ts';
import { plainWords } from './lead-title.ts';
import { frontMatterEnd } from './front-matter.ts';
import {
	Bullet,
	Checkbox,
	DrawnBlock,
	DrawnInline,
	Holder,
	LineBreak,
	Properties,
	Space,
	Words,
	linkAddress,
	opensLink
} from './widgets.ts';

/**
 * A note's markdown shown as the reader shows it, while it stays the text being edited
 * (decision 0170), like Obsidian's live preview. The marks of a part (`**`, `[[ ]]`) are hidden
 * until the cursor touches that part; the marks at the start of a line (`## `, `> `) until it is
 * in that line; and a block the reader draws (a table, a diagram, a formula) shows its markdown
 * while the cursor is in it. Only what is shown changes, never the text.
 */

type SyntaxNode = ReturnType<typeof syntaxTree>['topNode'];

export interface PreviewOptions {
	draw: Draw;
	/** Without `properties`, no line opens the front matter: something on the page does. */
	words: { properties?: string; task: string };
	/** The page of the note a link names; null when there is none to open, undefined when unknown. */
	linkOf: (target: string) => string | null | undefined;
	/**
	 * What the page shows between a note's title and its text. The text's first heading is that
	 * title then, and the front matter stays out of sight until the cursor goes there.
	 */
	underTitle?: HTMLElement;
}

/* Where the cursor is ------------------------------------------------------------------------- */

const press = StateEffect.define<boolean>();
const WRITING = ['input', 'delete', 'move', 'undo', 'redo'];

/**
 * The selection whose parts show their markdown. While a mouse button is down it stays what it
 * was: text that moved under the pointer would turn a click into a selection.
 */
const shown = StateField.define<{
	pressed: boolean;
	ranges: readonly { from: number; to: number }[];
}>({
	// Nothing at first: a note opens as the reader shows it.
	create: () => ({ pressed: false, ranges: [] }),
	update(value, tr) {
		let { pressed } = value;
		for (const effect of tr.effects) if (effect.is(press)) pressed = effect.value;
		// A task checked with its box, or a text put in place, is not someone writing at the cursor.
		const typed = tr.docChanged && WRITING.some((event) => tr.isUserEvent(event));
		if (tr.docChanged && !typed && tr.selection) return { pressed, ranges: [] };
		if (tr.docChanged && !typed && !tr.selection) {
			const map = (pos: number) => tr.changes.mapPos(pos);
			return {
				pressed,
				ranges: value.ranges.map(({ from, to }) => ({ from: map(from), to: map(to) }))
			};
		}
		// A press whose end never came (the system's menu took it) ends with the next key.
		if (typed) pressed = false;
		if (pressed && !typed) return pressed === value.pressed ? value : { ...value, pressed };
		if (!typed && !tr.selection && pressed === value.pressed) return value;
		return { pressed, ranges: tr.state.selection.ranges };
	}
});

function touches(state: EditorState, from: number, to: number): boolean {
	return state.field(shown).ranges.some((range) => range.from <= to && range.to >= from);
}
function lineTouched(state: EditorState, pos: number): boolean {
	const { from, to } = state.doc.lineAt(pos);
	return touches(state, from, to);
}

const pressing = ViewPlugin.define(
	(view) => {
		const release = () => {
			if (view.state.field(shown).pressed) view.dispatch({ effects: press.of(false) });
		};
		const { ownerDocument } = view.dom;
		// After the editor's own handler, which sets the selection.
		const up = () => setTimeout(release);
		ownerDocument.addEventListener('mouseup', up);
		ownerDocument.addEventListener('dragend', up);
		return {
			destroy() {
				ownerDocument.removeEventListener('mouseup', up);
				ownerDocument.removeEventListener('dragend', up);
			}
		};
	},
	{
		eventHandlers: {
			mousedown(event, view) {
				if (event.button === 0) view.dispatch({ effects: press.of(true) });
			},
			keydown(_, view) {
				if (view.state.field(shown).pressed) view.dispatch({ effects: press.of(false) });
			}
		}
	}
);

/* The blocks of a note ------------------------------------------------------------------------ */

type Kind =
	| 'text'
	| 'h1'
	| 'h2'
	| 'h3'
	| 'h4'
	| 'h5'
	| 'h6'
	| 'list'
	| 'quote'
	| 'callout'
	| 'code'
	| 'rule'
	| 'notes'
	| 'formula'
	| 'drawn';

/** The space above and below each block in the reader (`prose`), in `em` of the note's text. */
const SPACE: Record<Kind, [above: number, below: number]> = {
	text: [1.25, 1.25],
	h1: [0, 2],
	h2: [3, 1.5],
	h3: [2, 0.75],
	h4: [1.5, 0.5],
	h5: [0, 0],
	h6: [0, 0],
	list: [1.25, 1.25],
	quote: [1.6, 1.6],
	callout: [1.25, 1.25],
	code: [1.5, 1.5],
	rule: [3, 3],
	notes: [2.5, 1.25],
	formula: [1, 1],
	drawn: [1.75, 1.75]
};
/** What comes after one of these starts right under its space. */
const BOXES = new Set<Kind>(['quote', 'callout', 'code']);
const LEADS = new Set<Kind>(['h2', 'h3', 'h4', 'rule']);
const HEADING_SIZE: Partial<Record<Kind, number>> = { h1: 2.25, h2: 1.5, h3: 1.25 };

function spaceBetween(above: Kind | null, below: Kind): number {
	if (above === null) return 0;
	return LEADS.has(above) ? SPACE[above][1] : Math.max(SPACE[above][1], SPACE[below][0]);
}

/** The space of a block's first words, which shows where the block itself has less over it. */
function spaceInside(node: SyntaxNode, doc: Text): number {
	if (node.name === 'Blockquote') {
		if (calloutOf(node, doc)) return 0;
		const [first] = partsOf(node);
		return first ? Math.max(SPACE[kindOf(first, doc)][0], spaceInside(first, doc)) : 0;
	}
	return isList(node.name) ? (isLoose(node, doc) ? 1.25 : 0.5) : 0;
}

/** The space of the last block in a list, when it reaches out of the list. */
function spaceUnder(node: SyntaxNode, doc: Text): number {
	if (!isList(node.name) || !node.lastChild) return 0;
	const last = partsOf(node.lastChild).at(-1);
	if (!last) return 0;
	return isList(last.name)
		? spaceUnder(last, doc)
		: SPACE[spaceKind(last, kindOf(last, doc), doc)][1];
}

const DRAWN_CODE = /^(?:mermaid|query|base)$/;
const FORMULA_ONLY = /^\$\$(?!\$)[^$]+\$\$\s*$/;
const EMBED_ONLY = /^!\[\[(?![^\]]*\.(?!md\b)[A-Za-z0-9]{1,5}[\]|#])[^[\]\n]+\]\]\s*$/;
/** Blocks that a list or a quote holds only as the reader draws them, all of it together. */
const DEEP = new Set([
	'Table',
	'FencedCode',
	'CodeBlock',
	'HTMLBlock',
	'BlockMath',
	'HorizontalRule',
	...[1, 2, 3, 4, 5, 6].map((level) => `ATXHeading${level}`),
	'SetextHeading1',
	'SetextHeading2'
]);

function codeLanguage(node: SyntaxNode, doc: Text): string {
	const info = node.getChild('CodeInfo');
	return info ? (doc.sliceString(info.from, info.to).split(/\s/)[0]?.toLowerCase() ?? '') : '';
}

const isList = (name: string) => name === 'BulletList' || name === 'OrderedList';

const isBlank = (text: string) => /^[\s>]*$/.test(text);

/** The blocks in an item of a list or in a quote, without its marks. */
function partsOf(item: SyntaxNode): SyntaxNode[] {
	const parts: SyntaxNode[] = [];
	for (let node = item.firstChild; node; node = node.nextSibling) {
		if (node.name !== 'ListMark' && node.name !== 'QuoteMark') parts.push(node);
	}
	return parts;
}

/** Whether the reader gives the items of a list paragraphs: a blank line parts two of them. */
function isLoose(list: SyntaxNode, doc: Text): boolean {
	const parted = ({ from }: SyntaxNode, i: number) => {
		const { number } = doc.lineAt(from);
		return i > 0 && number > 1 && isBlank(doc.line(number - 1).text);
	};
	const items = list.getChildren('ListItem');
	return items.some(parted) || items.some((item) => partsOf(item).some(parted));
}

function holdsDeep(node: SyntaxNode): boolean {
	let found = false;
	const top = node.from;
	node.cursor().iterate((inner) => {
		if (inner.from === top && inner.name === node.name) return true;
		if (DEEP.has(inner.name) || inner.name === 'Blockquote') found = true;
		return !found && (isList(inner.name) || inner.name === 'ListItem');
	});
	return found;
}

/** A block as its space goes: one that is drawn has the space of what it is. */
function spaceKind(node: SyntaxNode, kind: Kind, doc: Text): Kind {
	const { name } = node;
	if (
		kind === 'text' &&
		isNotes(node, doc) &&
		!(node.prevSibling && isNotes(node.prevSibling, doc))
	) {
		return 'notes';
	}
	if (kind !== 'drawn' || name === 'Table' || name === 'FencedCode') return kind;
	if (name === 'BlockMath') return 'formula';
	if (name === 'Blockquote') return calloutOf(node, doc) ? 'callout' : 'quote';
	return 'text';
}

const isNotes = (node: SyntaxNode, doc: Text) =>
	FOOTNOTE.test(doc.sliceString(node.from, node.from + 200));

function kindOf(node: SyntaxNode, doc: Text): Kind {
	const { name } = node;
	const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(name)?.[1];
	if (heading) return `h${heading}` as Kind;
	if (name === 'Table' || name === 'BlockMath' || name === 'HTMLBlock') return 'drawn';
	if (name === 'HorizontalRule') return 'rule';
	if (name === 'CodeBlock') return 'code';
	if (name === 'FencedCode') return DRAWN_CODE.test(codeLanguage(node, doc)) ? 'drawn' : 'code';
	if (isList(name)) return holdsDeep(node) ? 'drawn' : 'list';
	if (name === 'Blockquote') {
		if (holdsDeep(node)) return 'drawn';
		const callout = calloutOf(node, doc);
		// One that folds is drawn, with the reader's arrow; a click shows its markdown.
		return callout ? (callout[2] ? 'drawn' : 'callout') : 'quote';
	}
	if (name === 'Paragraph') {
		const text = doc.sliceString(node.from, node.to);
		if (EMBED_ONLY.test(text) || FORMULA_ONLY.test(text)) return 'drawn';
	}
	return 'text';
}

function calloutOf(node: SyntaxNode, doc: Text): RegExpExecArray | null {
	const { text } = doc.lineAt(node.from);
	return CALLOUT.exec(text.replace(/^\s*>\s?/, ''));
}

interface Block {
	node: SyntaxNode;
	kind: Kind;
	/** Whole lines. */
	from: number;
	to: number;
	/** The space over it, in `em` of the text; after the title, the page's own is over it too. */
	space: number;
	afterTitle: boolean;
	/** The blank lines over it: from the start of the first to the end of the last. */
	gap: { from: number; to: number } | null;
	/** Nothing but front matter stands before it. */
	first: boolean;
}

/** Whether there is a block after the front matter that is this one. */
const startsAt = (node: SyntaxNode | null | undefined, start: number) =>
	node != null && node.from >= start;

/** The blocks between `from` and `to`, each with what stands over it. */
function blocksIn(state: EditorState, from: number, to: number, titled: boolean): Block[] {
	const { doc } = state;
	const start = frontMatterEnd(doc);
	const blocks: Block[] = [];
	let node = syntaxTree(state).topNode.childAfter(Math.max(from, start));
	let before = node?.prevSibling ?? null;
	if (before && before.from < start) before = null;
	// To the end of the last line: a block can start after some spaces of it.
	const end = doc.lineAt(to).to;
	for (; node && node.from <= end; before = node, node = node.nextSibling) {
		const kind = kindOf(node, doc);
		const first = doc.lineAt(Math.max(node.from, start));
		const last = doc.lineAt(node.to).to;
		const over = before ? doc.lineAt(before.to).to : start;
		const gap = first.from - 1 > over ? { from: over && over + 1, to: first.from - 1 } : null;
		const above = before && spaceKind(before, kindOf(before, doc), doc);
		const afterTitle =
			titled && (before ? above === 'h1' && !startsAt(before.prevSibling, start) : kind !== 'h1');
		const between = afterTitle ? 0 : spaceBetween(above, spaceKind(node, kind, doc));
		const under = before ? spaceUnder(before, doc) : 0;
		const space = Math.max(between, spaceInside(node, doc), under);
		blocks.push({ node, kind, from: first.from, to: last, space, afterTitle, gap, first: !before });
	}
	return blocks;
}

/** The size of a line with nothing in it. Firefox gives one more than its `line-height` alone. */
const blank = (height: string) => ({ 'line-height': height, height });

const em = (value: number) => `${Number(value.toFixed(4))}em`;
function length({ space, afterTitle }: Block): string {
	if (afterTitle) return space ? `calc(2rem + ${em(space)})` : '2rem';
	return space ? em(space) : '';
}

/* What takes whole lines ---------------------------------------------------------------------- */

/** Lines the reader does not have: a fence, the second blank line of two. */
const noLines = Decoration.replace({ block: true });
/** The front matter, which the arrows go into. */
const outOfSight = Decoration.replace({ block: true, enter: true });

/** Whether all that stands over the first words is out of sight, until the cursor goes there. */
function frontIsClosed(state: EditorState, { underTitle, words }: PreviewOptions): boolean {
	if (!underTitle && (words.properties || frontMatterEnd(state.doc) === 0)) return false;
	const start = frontMatterEnd(state.doc);
	const first = syntaxTree(state).topNode.childAfter(start);
	const from = first ? state.doc.lineAt(Math.max(first.from, start)).from : 0;
	return from > 0 && !touches(state, 0, from - 1);
}

/** One without code keeps its fence, or nothing of it would show. */
const isEmptyCode = (node: SyntaxNode, doc: Text) =>
	node.name === 'FencedCode' && doc.lineAt(node.to).number - doc.lineAt(node.from).number < 2;

function buildBlocks(state: EditorState, options: PreviewOptions): DecorationSet {
	const { doc } = state;
	const out: Range<Decoration>[] = [];
	const hide = (from: number, to: number) => out.push(noLines.range(from, to));

	const start = frontMatterEnd(doc);
	const { underTitle } = options;
	const closed = frontIsClosed(state, options);
	if (start > 0 && !underTitle && options.words.properties && !touches(state, 0, start)) {
		const widget = new Properties(options.words.properties);
		out.push(Decoration.replace({ widget, block: true }).range(0, start));
	}
	const blocks = blocksIn(state, 0, doc.length, underTitle !== undefined);
	if (blocks.length === 0 && underTitle) {
		// All of the text was deleted: the page's own part stays.
		const widget = new Holder(underTitle);
		out.push(Decoration.widget({ widget, block: true, side: 1 }).range(doc.length));
	}
	for (const block of blocks) {
		const { node, kind, from, to, first } = block;
		const gap = first && closed ? null : block.gap;
		if (first && closed && from > 0) out.push(outOfSight.range(0, from - 1));
		if (first && underTitle) {
			const widget = new Holder(underTitle);
			// Under the title, or over the text when someone took the title away.
			const [at, side] = kind === 'h1' ? [to, 1] : [from, -2];
			out.push(Decoration.widget({ widget, block: true, side }).range(at));
		} else if (gap && !touches(state, gap.from, gap.to)) {
			const first = doc.lineAt(gap.from);
			if (first.to < gap.to) hide(first.to + 1, gap.to);
		}
		const top = gap ? '' : length(block);
		const drawn = kind === 'drawn' || (kind === 'code' && !isEmptyCode(node, doc));
		const touched = touches(state, from, to);
		if (top && BOXES.has(kind) && (touched || !drawn)) {
			const widget = new Space(top);
			out.push(Decoration.widget({ widget, block: true, side: -1 }).range(from));
		}
		if (touched) continue;
		if (drawn) {
			const source = doc.sliceString(from, to);
			const widget = new DrawnBlock(source, top, options.draw);
			out.push(Decoration.replace({ widget, block: true }).range(from, to));
		} else if (node.name.startsWith('Setext')) {
			const line = doc.lineAt(to);
			if (line.from > from) hide(line.from, line.to);
		}
	}
	return Decoration.set(out, true);
}

const wholeLines = (options: PreviewOptions) =>
	StateField.define<DecorationSet>({
		create: (state) => buildBlocks(state, options),
		update(value, tr) {
			const { state, startState } = tr;
			const same =
				!tr.docChanged &&
				syntaxTree(state) === syntaxTree(startState) &&
				state.field(shown) === startState.field(shown);
			return same ? value : buildBlocks(state, options);
		},
		provide: (field) => EditorView.decorations.from(field)
	});

/* Lines and what is in them ------------------------------------------------------------------- */

const hidden = Decoration.replace({});
const dim = Decoration.mark({ class: 'cm-dim' });

const TAGS: Record<string, Decoration> = {
	StrongEmphasis: Decoration.mark({ tagName: 'strong' }),
	Emphasis: Decoration.mark({ tagName: 'em' }),
	Strikethrough: Decoration.mark({ tagName: 'del' }),
	Highlight: Decoration.mark({ tagName: 'mark' }),
	InlineCode: Decoration.mark({ tagName: 'code' })
};
const MARKS = new Set(['EmphasisMark', 'StrikethroughMark', 'HighlightMark', 'CodeMark']);
/** The HTML tags around words that show as what they mean. */
const TEXT_TAG = /^<(kbd|sub|sup|u|mark|s|del|ins|small|b|i|strong|em)>$/i;
const CLOSING_TAG = /^<\/(\w+)>$/;
const BLOCK_ID = /(?:^|\s)\^[A-Za-z0-9-]+[ \t]*$/;
const FOOTNOTE = /^\[\^([^\]\s]+)\]:[ \t]*/;

/** The numbers of the footnotes by their labels, in the order the text first names them. */
const numbered = new WeakMap<object, Map<string, number>>();
function footnoteNumbers(state: EditorState): Map<string, number> {
	const tree = syntaxTree(state);
	let numbers = numbered.get(tree);
	if (numbers) return numbers;
	numbers = new Map();
	const { doc } = state;
	tree.iterate({
		enter: (node) => {
			if (node.name !== 'Footnote') return;
			const text = doc.sliceString(node.from, node.to);
			if (doc.sliceString(node.to, node.to + 1) === ':') return;
			const key = text.startsWith('^') ? `^${node.from}` : text.slice(2, -1);
			if (!numbers?.has(key)) numbers?.set(key, (numbers?.size ?? 0) + 1);
		}
	});
	numbered.set(tree, numbers);
	return numbers;
}

class Painter {
	readonly #state: EditorState;
	readonly #doc: Text;
	readonly #options: PreviewOptions;
	readonly #out: Range<Decoration>[] = [];
	readonly #lines = new Map<number, { classes: string[]; style: Record<string, string> }>();
	/** The lines being painted: a block can be far longer than what is on the screen. */
	#from = 0;
	#to = 0;
	/** The other tag of each HTML tag around words, by where they start, in the block being painted. */
	#pairs: Map<number, { from: number; to: number }> | null = null;

	constructor(state: EditorState, options: PreviewOptions) {
		this.#state = state;
		this.#doc = state.doc;
		this.#options = options;
	}

	paint(from: number, to: number): void {
		this.#from = this.#doc.lineAt(from).from;
		this.#to = this.#doc.lineAt(to).to;
		const start = frontMatterEnd(this.#doc);
		if (from < start) {
			const last = this.#doc.lineAt(start - 1).from;
			this.#eachLine(0, last, (at) => this.#line(at, 'cm-yaml'));
			this.#line(0, 'cm-code-first');
			this.#line(last, 'cm-code-last');
		}
		for (const block of blocksIn(this.#state, from, to, this.#options.underTitle !== undefined))
			this.#block(block);
	}

	finish(): DecorationSet {
		for (const [at, { classes, style }] of this.#lines) {
			const attributes = {
				style: Object.entries(style)
					.map(([name, value]) => `${name}: ${value}`)
					.join('; ')
			};
			this.#out.push(Decoration.line({ class: classes.join(' '), attributes }).range(at));
		}
		return Decoration.set(this.#out, true);
	}

	#line(at: number, className = '', style: Record<string, string> = {}): void {
		const from = this.#doc.lineAt(at).from;
		let line = this.#lines.get(from);
		if (!line) this.#lines.set(from, (line = { classes: [], style: {} }));
		if (className && !line.classes.includes(className)) line.classes.push(className);
		Object.assign(line.style, style);
	}

	#eachLine(from: number, to: number, each: (at: number, text: string) => void): void {
		for (let at = from; at <= to;) {
			const line = this.#doc.lineAt(at);
			each(line.from, line.text);
			at = line.to + 1;
		}
	}

	/** The same for the lines being painted alone. */
	#eachShown(from: number, to: number, each: (at: number, text: string) => void): void {
		const first = Math.max(from, this.#from);
		if (first <= to) this.#eachLine(first, Math.min(to, this.#to), each);
	}

	/** Line by line: what a view plugin hides may not have a line break in it. */
	#hide(from: number, to: number): void {
		while (from < to) {
			const end = Math.min(to, this.#doc.lineAt(from).to);
			if (from < end) this.#out.push(hidden.range(from, end));
			from = end + 1;
		}
	}
	#mark(from: number, to: number, decoration: Decoration): void {
		if (from < to) this.#out.push(decoration.range(from, to));
	}
	#swap(
		from: number,
		to: number,
		widget: Bullet | Words | LineBreak | Checkbox | DrawnInline
	): void {
		const end = Math.min(to, this.#doc.lineAt(from).to);
		this.#out.push(Decoration.replace({ widget }).range(from, end));
		this.#hide(end + 1, to);
	}

	#block(block: Block): void {
		const { node, kind, from, to, space, afterTitle, first } = block;
		const state = this.#state;
		const gap = first && frontIsClosed(state, this.#options) ? null : block.gap;
		if (gap) this.#line(gap.from, 'cm-gap', blank(first ? em(1.25) : length(block) || '0'));
		else if (length(block) && !BOXES.has(kind)) {
			const top = afterTitle ? length(block) : em(space / (HEADING_SIZE[kind] ?? 1));
			this.#line(from, '', { 'padding-top': top });
		}
		const touched = touches(state, from, to);

		switch (kind) {
			case 'drawn':
				if (!touched) return;
				this.#eachShown(from, to, (at) => this.#line(at, 'cm-source'));
				return;
			case 'code':
				if (touched || isEmptyCode(node, this.#doc)) this.#code(node, from, to);
				return;
			case 'rule':
				if (lineTouched(state, from)) return;
				this.#line(from, 'cm-rule');
				this.#hide(from, to);
				return;
			case 'list':
				this.#list(node, 'note');
				break;
			case 'quote':
			case 'callout':
				this.#quote(node, kind, from, to);
				break;
			case 'text':
				this.#text(node, from, to);
				break;
			default:
				this.#eachLine(from, to, (at) => this.#line(at, `cm-heading cm-${kind}`));
				if (kind === 'h1' && first && this.#options.underTitle) this.#line(from, 'cm-note-title');
		}
		this.#inline(node, kind === 'h1' && first && this.#options.underTitle !== undefined);
	}

	#text(node: SyntaxNode, from: number, to: number): void {
		if (node.name === 'CommentBlock') {
			this.#mark(node.from, node.to, dim);
			return;
		}
		let notes = 0;
		const starts = spaceKind(node, 'text', this.#doc) === 'notes' && node.prevSibling !== null;
		this.#eachLine(from, to, (at, text) => {
			const found = FOOTNOTE.exec(text);
			if (!found) return;
			this.#line(at, '', { 'padding-inline-start': '2em', 'text-indent': '-2em' });
			// Over the first of them the reader has a line.
			if (notes++ === 0 && starts) this.#line(at, 'cm-footnotes');
			const end = at + found[0].length;
			if (touches(this.#state, at, end)) return;
			const number = footnoteNumbers(this.#state).get(found[1]);
			this.#swap(at, end, new Words(`${number ?? found[1]}. `, 'cm-marker cm-number'));
		});
		if (node.name === 'LinkReference' && notes === 0) this.#mark(node.from, node.to, dim);
	}

	/** A code block in its markdown: the cursor is in it, or there is no code in it yet. */
	#code(node: SyntaxNode, from: number, to: number): void {
		this.#eachShown(from, to, (at) => this.#line(at, 'cm-code'));
		this.#line(from, 'cm-code-first');
		this.#line(to, 'cm-code-last');
		if (node.name !== 'FencedCode') return;
		this.#line(from, 'cm-fence');
		if (node.lastChild?.name === 'CodeMark' && this.#doc.lineAt(to).from > from) {
			this.#line(to, 'cm-fence');
		}
	}

	/**
	 * A list and those in it, with the spaces the reader has between their parts. `around` says
	 * whether it stands in the note itself or in a quote; `beside` counts the lists around this one
	 * that start in the same line (`- - a`).
	 */
	#list(list: SyntaxNode, around: 'note' | 'quote', indent = 0, beside = 0): void {
		const inside = indent + 2;
		const loose = isLoose(list, this.#doc);
		// The space of a paragraph in an item, which only a loose list has.
		const paragraph = around === 'note' ? 0.75 : 1.25;
		const items = !loose ? 0.5 : indent === 0 ? 1.25 : paragraph;
		const nested = (inner: SyntaxNode) => Math.max(0.75, isLoose(inner, this.#doc) ? paragraph : 0);
		let before: SyntaxNode | null = null;
		let number = parseInt(this.#doc.sliceString(list.from, list.from + 9), 10);
		for (let item = list.firstChild; item; item = item.nextSibling) {
			if (item.from > this.#to) break;
			if (item.to < this.#from) {
				before = item;
				number++;
				continue;
			}
			const line = this.#doc.lineAt(item.from);
			const marker = item.getChild('ListMark');
			if (!marker) continue;
			const sameLine = before ? 0 : beside;
			if (before) {
				const last = partsOf(before).at(-1);
				this.#spaceOver(line.from, Math.max(items, last && isList(last.name) ? nested(last) : 0));
			}
			this.#eachShown(line.from, item.to, (at, text) => {
				const quote = /^(?:\s*>\s?)*/.exec(text)?.[0].length ?? 0;
				if (at !== line.from) {
					const lead = /^\s*/.exec(text.slice(quote))?.[0].length ?? 0;
					if (lead < text.length - quote) this.#hide(at + quote, at + quote + lead);
				}
				// A quote has a space of its own before its text.
				const start = inside + (around === 'quote' ? 1 : 0);
				this.#line(at, '', { 'padding-inline-start': em(start) });
			});
			const quote = /^(?:\s*>\s?)*/.exec(line.text)?.[0].length ?? 0;
			if (!sameLine) this.#hide(line.from + quote, marker.from);
			this.#line(line.from, '', { 'text-indent': em(-2 * (sameLine + 1)) });
			this.#marker(item, marker, number++);
			for (const inner of partsOf(item)) {
				const beginsLine = inner.from > line.to;
				if (isList(inner.name)) {
					if (beginsLine)
						this.#spaceOver(inner.from, Math.max(nested(inner), loose ? paragraph : 0));
					this.#list(inner, around, inside, beginsLine ? 0 : sameLine + 1);
				} else if (beginsLine) this.#spaceOver(inner.from, paragraph);
			}
			before = item;
		}
	}

	/** The space over a part of a list: its blank lines have the size of it, or the line has it. */
	#spaceOver(at: number, space: number): void {
		const line = this.#doc.lineAt(at);
		let above = line.number - 1;
		for (let height = space; above > 0; above--, height = 0) {
			const { from, text } = this.#doc.line(above);
			if (!isBlank(text)) break;
			this.#line(from, 'cm-gap', blank(height ? em(height) : '0'));
		}
		if (above === line.number - 1) this.#line(line.from, '', { 'padding-top': em(space) });
	}

	#marker(item: SyntaxNode, marker: SyntaxNode, number: number): void {
		const doc = this.#doc;
		const line = doc.lineAt(marker.from);
		const pad = /^\s*/.exec(line.text.slice(marker.to - line.from))?.[0].length ?? 0;
		const end = marker.to + pad;
		const box = /^\[([^\]\n])\](?:[ \t]+|$)/.exec(line.text.slice(end - line.from));
		if (box) {
			const all = end + box[0].length;
			if (touches(this.#state, marker.from, all - 1)) {
				this.#mark(marker.from, all, Decoration.mark({ class: 'cm-marker' }));
				return;
			}
			const label = plainWords(doc.sliceString(all, line.to)) || this.#options.words.task;
			this.#swap(marker.from, all, new Checkbox(box[1] !== ' ', label));
			return;
		}
		if (!touches(this.#state, marker.from, marker.to)) {
			const bullet = item.parent?.name === 'BulletList';
			// The reader counts from the first number, whatever the others say.
			const widget = bullet ? new Bullet() : new Words(`${number}. `, 'cm-marker cm-number');
			this.#swap(marker.from, end, widget);
			return;
		}
		this.#mark(marker.from, end, Decoration.mark({ class: 'cm-marker cm-number' }));
	}

	#quote(node: SyntaxNode, kind: 'quote' | 'callout', from: number, to: number): void {
		const doc = this.#doc;
		const found = kind === 'callout' ? calloutOf(node, doc) : null;
		const className = found ? `cm-callout callout-${calloutKind(found[1])}` : 'cm-quote';
		this.#eachShown(from, to, (at, text) => {
			const end = at + (/^\s*>\s?/.exec(text)?.[0].length ?? 0);
			this.#line(at, className);
			if (!lineTouched(this.#state, at)) this.#hide(at, end);
			if (isBlank(text)) this.#line(at, '', blank('1.25em'));
		});
		const list = node.getChild('BulletList') ?? node.getChild('OrderedList');
		for (let inner = list; inner; inner = inner.nextSibling) {
			if (isList(inner.name)) this.#list(inner, 'quote');
		}
		if (!found) return;
		this.#line(from, 'cm-callout-first');
		this.#line(to, 'cm-callout-last');
		const second = doc.lineAt(from).to + 1;
		if (second <= to && !isBlank(doc.lineAt(second).text)) {
			this.#line(second, '', { 'padding-top': '1.25em' });
		}
		if (lineTouched(this.#state, from)) return;
		const line = doc.lineAt(from);
		const type = line.from + line.text.indexOf('[!');
		const end = type + found[0].length;
		const title = end >= line.to ? titleCase(found[1]) : '';
		this.#swap(type, end, new Words(title, 'cm-callout-icon'));
	}

	/** `asTitle`: the page shows the words of its title alike, whatever marks they have. */
	#inline(block: SyntaxNode, asTitle = false): void {
		this.#pairs = null;
		const state = this.#state;
		const doc = this.#doc;
		const text = (from: number, to: number) => doc.sliceString(from, to);
		block.cursor().iterate((ref) => {
			const { name, from, to } = ref;
			if (to < this.#from || from > this.#to) return false;
			const tag = TAGS[name];
			if (tag) {
				if (!asTitle) this.#mark(from, to, tag);
				return true;
			}
			if (MARKS.has(name)) {
				const parent = ref.node.parent;
				if (parent && !touches(state, parent.from, parent.to)) this.#hide(from, to);
				return true;
			}
			switch (name) {
				case 'HeaderMark': {
					if (block.name.startsWith('Setext')) this.#mark(from, to, dim);
					else if (!lineTouched(state, from)) {
						const line = doc.lineAt(from);
						const after = /^\s*/.exec(text(to, line.to))?.[0].length ?? 0;
						const over = text(line.from, from);
						const before = over.length - over.trimEnd().length;
						this.#hide(from - (from === block.from ? 0 : before), to + after);
					}
					return false;
				}
				case 'Link':
					return this.#link(ref.node);
				case 'Autolink':
					if (!touches(state, from, to)) {
						this.#hide(from, from + 1);
						this.#hide(to - 1, to);
					}
					this.#address(from + 1, to - 1, text(from + 1, to - 1));
					return false;
				case 'URL':
					this.#address(from, to, text(from, to));
					return false;
				case 'NoteLink':
					if (!asTitle) this.#noteLink(from, to);
					return false;
				case 'Image':
				case 'InlineMath':
					if (!touches(state, from, to)) {
						this.#swap(from, to, new DrawnInline(text(from, to), this.#options.draw));
					}
					return false;
				case 'Footnote': {
					if (text(to, to + 1) === ':' || touches(state, from, to)) return false;
					if (asTitle) {
						this.#hide(from, to);
						return false;
					}
					const source = text(from, to);
					const key = source.startsWith('^') ? `^${from}` : source.slice(2, -1);
					const number = footnoteNumbers(state).get(key);
					this.#swap(from, to, new Words(String(number ?? key), 'cm-footnote', 'sup'));
					return false;
				}
				case 'Tag':
					if (!asTitle) this.#mark(from, to, Decoration.mark({ class: 'note-tag' }));
					return false;
				case 'Hidden':
				case 'Comment':
					this.#mark(from, to, dim);
					return false;
				case 'HTMLTag':
					if (!asTitle) this.#htmlTag(block, from, to);
					return false;
				case 'Entity': {
					if (touches(state, from, to)) return false;
					const box = document.createElement('textarea');
					box.innerHTML = text(from, to);
					this.#swap(from, to, new Words(box.value, ''));
					return false;
				}
				case 'Escape':
					if (!touches(state, from, to)) this.#hide(from, from + 1);
					return false;
				case 'HardBreak':
					if (!lineTouched(state, from) && text(from, from + 1) === '\\')
						this.#hide(from, from + 1);
					return false;
				default:
					return true;
			}
		});
		if (block.from < this.#from && !asTitle) this.#aroundShown(block);
		// `^block-id` at the end of a line, which links lead to and the reader hides.
		this.#eachShown(block.from, block.to, (at, line) => {
			const found = BLOCK_ID.exec(line);
			if (found && !lineTouched(state, at)) this.#hide(at + found.index, at + line.length);
		});
	}

	#address(from: number, to: number, href: string): void {
		const address = /^(?:https?|mailto):/i.test(href)
			? href
			: href.includes('@')
				? `mailto:${href}`
				: `https://${href}`;
		this.#mark(from, to, link(URL.canParse(address) ? address : undefined));
	}

	/** `[words](address)`: the words, as a link. Without an address it is text in brackets. */
	#link(node: SyntaxNode): boolean {
		const marks = node.getChildren('LinkMark');
		const url = node.getChild('URL');
		const label = node.getChild('LinkLabel');
		if (marks.length < 2 || !(url || label)) return true;
		const [open, close] = marks;
		const href = url ? this.#doc.sliceString(url.from, url.to).replace(/^<|>$/g, '') : '';
		const web = /^(?:https?|mailto):/i.test(href);
		const note = web || !href ? undefined : this.#options.linkOf(decode(href));
		this.#mark(open.to, close.from, link(web ? href : note));
		if (!touches(this.#state, node.from, node.to)) {
			this.#hide(open.from, open.to);
			this.#hide(close.from, node.to);
		} else if (url) this.#mark(close.from, node.to, dim);
		// The words may have marks of their own; the address is no link beside them.
		for (let inner = node.firstChild; inner; inner = inner.nextSibling) {
			const tag = TAGS[inner.name];
			if (!tag) continue;
			this.#mark(inner.from, inner.to, tag);
			if (touches(this.#state, inner.from, inner.to)) continue;
			for (let mark = inner.firstChild; mark; mark = mark.nextSibling) {
				if (MARKS.has(mark.name)) this.#hide(mark.from, mark.to);
			}
		}
		return false;
	}

	#noteLink(from: number, to: number): void {
		const source = this.#doc.sliceString(from, to);
		const found = [...source.matchAll(NOTE_LINK)][0] as (string | undefined)[] | undefined;
		if (!found) return;
		const [, bang = '', target = '', heading, alias] = found;
		const href = target.trim() ? this.#options.linkOf(target.trim()) : undefined;
		const start = from + bang.length + 2;
		if (touches(this.#state, from, to)) {
			this.#mark(start, to - 2, link(href));
			return;
		}
		if (alias?.trim()) {
			this.#hide(from, to - 2 - alias.length);
			this.#mark(to - 2 - alias.length, to - 2, link(href));
		} else {
			this.#hide(from, start);
			this.#mark(start, to - 2, link(href));
			const hash = start + target.length;
			if (heading !== undefined) {
				if (target) this.#swap(hash, hash + 1, new Words(' › ', ''));
				else this.#hide(hash, hash + 1);
			}
			if (alias !== undefined) this.#hide(to - 3 - alias.length, to - 2);
		}
		this.#hide(to - 2, to);
	}

	#htmlTag(block: SyntaxNode, from: number, to: number): void {
		if (/^<br\s*\/?>$/i.test(this.#doc.sliceString(from, to)) && !touches(this.#state, from, to)) {
			this.#swap(from, to, new LineBreak());
			return;
		}
		this.#pairs ??= this.#tagPairs(block);
		const other = this.#pairs.get(from);
		if (!other) {
			this.#mark(from, to, dim);
			return;
		}
		const opens = other.from > from;
		if (opens) {
			const tagName = TEXT_TAG.exec(this.#doc.sliceString(from, to))?.[1].toLowerCase();
			this.#mark(to, other.from, Decoration.mark({ tagName }));
		}
		const [start, end] = opens ? [from, other.to] : [other.from, to];
		if (touches(this.#state, start, end)) this.#mark(from, to, dim);
		else this.#hide(from, to);
	}

	/** The words of HTML tags that open above the lines being painted, and close in or under them. */
	#aroundShown(block: SyntaxNode): void {
		this.#pairs ??= this.#tagPairs(block);
		for (const [at, close] of this.#pairs) {
			const open = this.#pairs.get(close.from);
			if (!open || at >= this.#from || close.from <= this.#from) continue;
			const tagName = TEXT_TAG.exec(this.#doc.sliceString(at, open.to))?.[1].toLowerCase();
			this.#mark(open.to, close.from, Decoration.mark({ tagName }));
		}
	}

	/** Which tag closes which, among the tags that stand in the same part of the text. */
	#tagPairs(block: SyntaxNode): Map<number, { from: number; to: number }> {
		const pairs = new Map<number, { from: number; to: number }>();
		type Open = Map<string, { from: number; to: number }[]>;
		const parts: Open[] = [];
		block.cursor().iterate(
			({ name, from, to }) => {
				const open = parts.at(-1);
				parts.push(new Map());
				if (name !== 'HTMLTag' || !open) return;
				const tag = this.#doc.sliceString(from, to);
				const opening = TEXT_TAG.exec(tag)?.[1].toLowerCase();
				if (opening) {
					const same = open.get(opening);
					if (same) same.push({ from, to });
					else open.set(opening, [{ from, to }]);
					return;
				}
				const start = open.get(CLOSING_TAG.exec(tag)?.[1].toLowerCase() ?? '')?.pop();
				if (!start) return;
				pairs.set(start.from, { from, to });
				pairs.set(from, start);
			},
			() => {
				parts.pop();
			}
		);
		return pairs;
	}
}

const missing = Decoration.mark({ class: 'wikilink-missing' });

function link(href: string | null | undefined): Decoration {
	if (href === null) return missing;
	return Decoration.mark({
		tagName: 'a',
		attributes: href ? { 'data-href': href } : {}
	});
}

function decode(value: string): string {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}

const lines = (options: PreviewOptions) =>
	ViewPlugin.define(
		(view) => {
			const paint = (state: EditorState, ranges: readonly { from: number; to: number }[]) => {
				const painter = new Painter(state, options);
				for (const { from, to } of ranges) painter.paint(from, to);
				return painter.finish();
			};
			return {
				decorations: paint(view.state, view.visibleRanges),
				update(update: ViewUpdate) {
					const { state, startState } = update;
					if (
						update.docChanged ||
						update.viewportChanged ||
						syntaxTree(state) !== syntaxTree(startState) ||
						state.field(shown) !== startState.field(shown)
					) {
						this.decorations = paint(state, update.view.visibleRanges);
					}
				}
			};
		},
		{ decorations: (plugin) => plugin.decorations }
	);

/* The colours of code ------------------------------------------------------------------------- */

const coloured = StateEffect.define<null>();

/** The classes the reader's highlighter gives to the text of a code block, by place in it. */
function tokensOf(html: string): { from: number; to: number; class: string }[] {
	const box = document.createElement('div');
	box.innerHTML = html;
	const code = box.querySelector('pre code');
	const out: { from: number; to: number; class: string }[] = [];
	if (!code) return out;
	const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
	let at = 0;
	while (walker.nextNode()) {
		const { length } = walker.currentNode.nodeValue ?? '';
		const token = walker.currentNode.parentElement?.closest('.token');
		if (token && length > 0) out.push({ from: at, to: at + length, class: token.className });
		at += length;
	}
	return out;
}

/** The code someone is in, in the reader's colours. While it is drawn again, the text keeps the ones it had. */
const codeColours = ({ draw }: PreviewOptions) =>
	ViewPlugin.define(
		(view) => {
			let gone = false;
			/** A block is being drawn. One at a time: what is typed meanwhile is drawn after it. */
			let drawing = false;
			/** Asked for since the last change: what is too big to be kept is not drawn again and again. */
			const asked = new Set<string>();
			const plugin = {
				decorations: Decoration.none,
				paint(target: EditorView) {
					if (drawing) return;
					const { state, visibleRanges } = target;
					for (const range of visibleRanges) {
						for (const { node, kind, from, to } of blocksIn(state, range.from, range.to, false)) {
							const code = node.getChild('CodeText');
							if (kind !== 'code' || !code || !codeLanguage(node, state.doc)) continue;
							if (!touches(state, from, to)) continue;
							const source = state.doc.sliceString(from, to);
							const html = draw(source);
							if (typeof html !== 'string') {
								if (asked.has(source)) continue;
								asked.add(source);
								drawing = true;
								void html.then(() => {
									drawing = false;
									if (!gone) view.dispatch({ effects: coloured.of(null) });
								});
								return;
							}
							this.decorations = this.decorations.update({
								filterFrom: from,
								filterTo: to,
								filter: () => false,
								add: tokensOf(html)
									.map((token) => ({ ...token, to: Math.min(token.to, to - code.from) }))
									.filter((token) => token.from < token.to)
									.map((token) =>
										Decoration.mark({ class: token.class }).range(
											code.from + token.from,
											code.from + token.to
										)
									)
							});
						}
					}
				},
				update(update: ViewUpdate) {
					if (update.docChanged) {
						asked.clear();
						this.decorations = this.decorations.map(update.changes);
					}
					if (
						update.docChanged ||
						update.viewportChanged ||
						update.state.field(shown) !== update.startState.field(shown) ||
						syntaxTree(update.state) !== syntaxTree(update.startState) ||
						update.transactions.some((tr) => tr.effects.some((effect) => effect.is(coloured)))
					) {
						this.paint(update.view);
					}
				},
				destroy() {
					gone = true;
				}
			};
			plugin.paint(view);
			return plugin;
		},
		{ decorations: (plugin) => plugin.decorations }
	);

/* Moving and opening -------------------------------------------------------------------------- */

/** The arrows go into a drawn block, where they would pass over it. */
function intoDrawn(field: StateField<DecorationSet>, forward: boolean) {
	return (view: EditorView): boolean => {
		const { state } = view;
		const range = state.selection.main;
		if (!range.empty) return false;
		const target = view.moveVertically(range, forward).head;
		const [from, to] = forward ? [range.head, target] : [target, range.head];
		let block: { from: number; to: number } | null = null;
		RangeSet.spans([state.field(field)], from, to, {
			span: () => undefined,
			point: (start, end, decoration) => {
				const { widget, enter } = decoration.spec as { widget?: unknown; enter?: boolean };
				if (!enter && !(widget instanceof DrawnBlock || widget instanceof Properties)) return;
				if (!block || !forward) block = { from: start, to: end };
			}
		});
		// A rule is a line too thin for the arrows to stop at.
		syntaxTree(state).iterate({
			from,
			to,
			enter: ({ name, from: start, to: end }) => {
				if (name !== 'HorizontalRule' || start <= from || end >= to) return;
				if (!block || (forward ? start < block.from : start > block.from))
					block = { from: start, to: end };
			}
		});
		const found = block as { from: number; to: number } | null;
		if (!found || (range.head >= found.from && range.head <= found.to)) return false;
		const head = forward ? found.from : state.doc.lineAt(found.to).from;
		view.dispatch({ selection: { anchor: head }, scrollIntoView: true, userEvent: 'select' });
		return true;
	};
}

/** Ctrl (⌘ on Apple platforms) and a click opens a link in another tab: a click alone edits it. */
const openLinks = EditorView.domEventHandlers({
	mousedown(event) {
		if (!opensLink(event)) return false;
		const link = (event.target as Element).closest('[data-href], a[href]');
		const href = link && (link.getAttribute('data-href') ?? linkAddress(link));
		if (!href) return false;
		window.open(href, '_blank', 'noopener,noreferrer');
		event.preventDefault();
		return true;
	}
});

export function livePreview(options: PreviewOptions): Extension {
	const field = wholeLines(options);
	return [
		shown,
		pressing,
		field,
		lines(options),
		codeColours(options),
		openLinks,
		Prec.high(
			keymap.of([
				{ key: 'ArrowDown', run: intoDrawn(field, true) },
				{ key: 'ArrowUp', run: intoDrawn(field, false) }
			])
		)
	];
}
