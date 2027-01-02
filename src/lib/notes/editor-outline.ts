/**
 * The outline of a note being edited: its headings read from the markdown, and the editor's side
 * of going to one. It loads with CodeMirror, so only when someone edits.
 */
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import type { EditorView } from '@codemirror/view';
import { INLINE_TAGS } from '#lib/markdown/html-allowlist.ts';
import { FRONTMATTER } from '#lib/markdown/link-syntax.ts';
import { HEADING_TOP_REM, reachedPx, rem, type TextHeading } from './outline.ts';

const HEADING = /^(?:ATX|Setext)Heading([1-6])$/;

/** The syntax inside a line, which a parser that only looks for blocks does without. */
const INLINE = [
	'Escape',
	'Entity',
	'InlineCode',
	'HTMLTag',
	'Emphasis',
	'Strikethrough',
	'HardBreak',
	'Link',
	'Image',
	'Autolink',
	'Subscript',
	'Superscript',
	'Emoji',
	'LinkEnd'
];

type Syntax = NonNullable<Parameters<typeof markdown>[0]>['extensions'];

const parserWith = (extensions: Syntax) =>
	markdown({ base: markdownLanguage, addKeymap: false, completeHTMLTags: false, extensions })
		.language.parser;

/**
 * The parser without what goes inside a line: it finds the headings of a long note in some
 * milliseconds, while a paragraph of thousands of links takes the whole one seconds.
 */
const blocks = parserWith({ remove: INLINE });

/** What Obsidian adds inside a heading, by the reader's rules (`obsidian.ts`, `math-text.ts`). */
const OBSIDIAN = {
	// `[[#Dates]]`, a heading of the note itself, is a link here too.
	NoteLink: /^\[\[(?=[^\]])([^[\]|#\n]*)(?:#([^[\]|\n]*))?(?:\|([^[\]\n]*))?\]\]/,
	Footnote: /^(?:\[\^[^\]\s]+\]|\^\[[^[\]]+\])/,
	// `$5 to $10` is text: a `$` closes math only after a character and never before a digit.
	Math: /^(?:\$\$(?!\$)[^$]+\$\$(?!\$)|\$(?![\s$])(?:\\.|[^\\$])*?(?:\\.|[^\\$\s])\$(?![\d$]))/,
	Highlight: /^==(?=[^\s=])(?:[^=]|=(?!=))*?(?<=\S)==/
};

/** The parser of one heading's own text. */
const inline = parserWith({
	defineNodes: Object.keys(OBSIDIAN),
	remove: ['Subscript', 'Superscript', 'Emoji'],
	parseInline: Object.entries(OBSIDIAN).map(([name, syntax]) => ({
		name,
		before: 'Escape',
		parse(cx, _next, pos) {
			const found = syntax.exec(cx.slice(pos, cx.end));
			if (!found) return -1;
			const to = pos + found[0].length;
			// The words of a highlight have syntax of their own, and the others none.
			const inside =
				name === 'Highlight' ? cx.parser.parseInline(cx.slice(pos + 2, to - 2), pos + 2) : [];
			return cx.addElement(cx.elt(name, pos, to, inside));
		}
	}))
});

/** The most characters of one heading that are read. */
const MAX_HEADING_CHARS = 1000;

/** A part of a heading's markdown and the words the reader shows in its place. */
interface Cut {
	from: number;
	to: number;
	words: string;
}

/** Parts of a heading's markdown that the reader does not show. */
const HIDDEN = new Set(['EmphasisMark', 'CodeMark', 'StrikethroughMark', 'Comment']);

/** In front of a heading's own markdown, so that a `- ` or a `#` at its start stays text. */
const LEAD = 'x ';

/** The entities that turn up in a heading; any other stays as it is written. */
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };

function entity(text: string): string {
	const name = text.slice(1, -1);
	if (!name.startsWith('#')) return ENTITIES[name] ?? text;
	const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
	return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : text;
}

/**
 * What the reader shows for a tag: nothing for one it keeps, and the tag itself for any other.
 * `lower` is the heading in lower case, where a tag it keeps has its other half.
 */
function tagWords(tag: string, lower: string): string {
	const [, end, written] = /^<(\/?)([A-Za-z][\w-]*)/.exec(tag) ?? [];
	const name = written?.toLowerCase();
	if (name === 'br') return ' ';
	const other = lower.includes(end ? `<${name}` : `</${name}`);
	return name && INLINE_TAGS.has(name) && other ? '' : tag;
}

/** The label of a link or a footnote, as its definition and its uses are compared. */
const labelKey = (label: string) => label.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The words the reader shows for a heading's own markdown (without its `##`). `defined` holds the
 * labels the note gives an address or a footnote: `[Draft]` without one is text.
 */
function headingWords(markdown: string, defined: Set<string>): string {
	const source = LEAD + markdown.trim().slice(0, MAX_HEADING_CHARS);
	const lower = source.toLowerCase();
	const cuts: Cut[] = [];
	const cut = (from: number, to: number, words = '') => cuts.push({ from, to, words });
	inline.parse(source).iterate({
		enter({ name, from, to, node }) {
			const text = source.slice(from, to);
			if (HIDDEN.has(name)) cut(from, to);
			// `\*` is a star: only the backslash goes.
			else if (name === 'Escape') cut(from, from + 1);
			else if (name === 'Entity') cut(from, to, entity(text));
			else if (name === 'HTMLTag') cut(from, to, tagWords(text, lower));
			else if (name === 'Math') {
				const marks = text.startsWith('$$') ? 2 : 1;
				cut(from, to, text.slice(marks, -marks).trim());
			} else if (name === 'Highlight') {
				cut(from, from + 2);
				cut(to - 2, to);
			} else if (name === 'NoteLink') {
				const [, note, heading, alias] = OBSIDIAN.NoteLink.exec(text) ?? [];
				const parts = [note, heading].flatMap((part) => part?.trim() || []);
				cut(from, to, alias?.trim() || parts.join(' › '));
			} else if (name === 'Footnote') {
				if (text.startsWith('^') || defined.has(labelKey(text.slice(1, -1)))) cut(from, to);
			} else if (name === 'Autolink') {
				cut(from, from + 1);
				cut(to - 1, to);
			} else if (name === 'Link' || name === 'Image') {
				const [open, close, address] = node.getChildren('LinkMark');
				if (!open || !close) return;
				const own = source.slice(open.to, close.from);
				const label = node.getChild('LinkLabel');
				const named = label && source.slice(label.from + 1, label.to - 1).trim();
				if (!address && !defined.has(labelKey(named || own))) return;
				cut(open.from, open.to);
				cut(close.from, to);
			}
		}
	});
	let text = '';
	let at = LEAD.length;
	for (const { from, to, words } of cuts.sort((a, b) => a.from - b.from)) {
		if (from < at) continue;
		text += source.slice(at, from) + words;
		at = to;
	}
	return (text + source.slice(at)).replace(/\s+/g, ' ').trim();
}

/** Code and math inside a paragraph, up to a blank line, and `$$` math: a `%%` in them is text. */
const LITERAL =
	/(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[^]){0,1000}?(?<!`)\1(?!`)|\$\$(?!\$)[^$]{1,1000}\$\$|(?<![\\$])\$(?![\s$])(?:(?!\n[ \t]*\n)[^$]){0,1000}?(?<!\s)\$(?![\d$])/g;

/**
 * The text without its `%%…%%` comments, which may run over many blocks, and where each piece
 * that is left was, as the reader hides them (`withoutComments` in `obsidian.ts`).
 */
function withoutComments(body: string): { text: string; pieces: { at: number; from: number }[] } {
	const whole = { text: body, pieces: [{ at: 0, from: 0 }] };
	if (!body.includes('%%')) return whole;
	const code: [number, number][] = [];
	blocks.parse(body).iterate({
		enter({ name, from, to }) {
			if (name === 'FencedCode' || name === 'CodeBlock') code.push([from, to]);
		}
	});
	for (const span of body.matchAll(LITERAL)) code.push([span.index, span.index + span[0].length]);
	code.sort((a, b) => a[0] - b[0]);
	const marks: number[] = [];
	let next = 0;
	for (let at = body.indexOf('%%'); at !== -1; at = body.indexOf('%%', at)) {
		while (next < code.length && code[next][1] <= at) next++;
		if (next < code.length && code[next][0] <= at) {
			at = code[next][1];
			continue;
		}
		marks.push(at);
		at += 2;
	}
	let text = '';
	let from = 0;
	const pieces: { at: number; from: number }[] = [];
	for (let i = 0; i <= marks.length; i += 2) {
		pieces.push({ at: text.length, from });
		text += body.slice(from, marks[i]);
		// A comment left open hides the rest of the note.
		if (i + 1 >= marks.length) break;
		from = marks[i + 1] + 2;
	}
	return { text, pieces };
}

/** The headings of a note's markdown, with the words the reader shows for each. */
export function textHeadings(content: string): TextHeading[] {
	const block = FRONTMATTER.exec(content)?.[0] ?? '';
	const source = content.slice(block.length);
	const { text: body, pieces } = withoutComments(source);
	const found: { depth: number; own: string; line: number }[] = [];
	const defined = new Set<string>();
	let line = block.split('\n').length;
	let counted = 0;
	let piece = 0;

	blocks.parse(body).iterate({
		enter(node) {
			if (node.name === 'LinkReference') {
				const label = node.node.getChild('LinkLabel');
				if (label) defined.add(labelKey(body.slice(label.from + 1, label.to - 1)));
				return;
			}
			const depth = HEADING.exec(node.name)?.[1];
			if (!depth) return;
			while (piece + 1 < pieces.length && pieces[piece + 1].at <= node.from) piece++;
			const from = pieces[piece].from + node.from - pieces[piece].at;
			for (; counted < from; counted++) if (source[counted] === '\n') line++;
			// Its own marks go: the `##`, the line under it, and the `>` of a quote it runs over.
			let own = '';
			let at = node.from;
			for (let mark = node.node.firstChild; mark; mark = mark.nextSibling) {
				own += body.slice(at, mark.from);
				at = mark.to;
			}
			own += body.slice(at, node.to);
			// What is left of the line under it, such as the `>` in front.
			if (node.name.startsWith('Setext')) own = own.replace(/\n[^\n]*$/, '');
			found.push({ depth: Number(depth), own, line });
			return false;
		}
	});
	for (const [, label] of body.matchAll(/^[ \t>*+\-\d.)]{0,40}\[(\^[^\]\s]+)\]:/gm))
		defined.add(labelKey(label));
	return found
		.map(({ depth, own, line }) => ({ depth, text: headingWords(own, defined), line }))
		.filter(({ text }) => text !== '');
}

/** The index of the last heading at or above the first line in view, or -1 above the first one. */
export function reachedLine(view: EditorView, headings: TextHeading[]): number {
	const height = reachedPx() - view.documentTop;
	if (height < 0) return -1;
	const line = view.state.doc.lineAt(view.lineBlockAtHeight(height).from).number;
	return headings.findLastIndex((heading) => heading.line <= line);
}

/** The most times the scroll is corrected, once a frame. */
const MAX_CORRECTIONS = 10;

/**
 * Brings a line of the editor near the top of the window, with the cursor at its start. The focus
 * goes to the text too, except on a touch screen, where it would open the on-screen keyboard over
 * the part the person went to read.
 *
 * The page scrolls, and not the editor, so this does it instead of `EditorView.scrollIntoView`,
 * whose steps the page's smooth scrolling would break. The editor only guesses the height of the
 * lines it has not drawn, so the place is corrected as it draws those around the line.
 */
export function goToLine(view: EditorView, line: number): void {
	const { doc } = view.state;
	const { from } = doc.line(Math.min(line, doc.lines));
	view.dispatch({ selection: { anchor: from } });
	// The editor's own focus: after the element's, the browser's cursor, still in its old place,
	// could win.
	if (!matchMedia('(pointer: coarse)').matches) view.focus();

	const place = HEADING_TOP_REM * rem();
	let left = MAX_CORRECTIONS;
	const scroll = () => {
		if (!view.dom.isConnected) return;
		const away = view.documentTop + view.lineBlockAt(from).top - place;
		const before = window.scrollY;
		if (Math.abs(away) >= 1) window.scrollBy({ top: away, behavior: 'instant' });
		// Two frames without a change: the lines around it are drawn. The page's end stops it too.
		left = window.scrollY === before ? Math.min(left - 1, 1) : left - 1;
		if (left > 0) requestAnimationFrame(scroll);
	};
	scroll();
}
