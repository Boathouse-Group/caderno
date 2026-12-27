import type { BlockContext, Element, InlineContext, Line, MarkdownConfig } from '@lezer/markdown';
import { NOTE_LINK } from '#lib/markdown/obsidian.ts';
import { frontMatterEnd } from './front-matter.ts';

/**
 * Obsidian's syntax for the editor's incremental parser (decision 0170), beside the GFM that
 * `@codemirror/lang-markdown` brings: note links, highlights, math, footnotes, tags and
 * comments. It says where things are; what they look like is `live-preview.ts`. The rules are
 * the reader's (`obsidian.ts`, `math-text.ts`), whose parser would read the whole note at every key.
 */

const BANG = 33;
const HASH = 35;
const DOLLAR = 36;
const PERCENT = 37;
const EQUALS = 61;
const BRACKET = 91;
const CARET = 94;
const TILDE = 126;

/** Longer than any of these ever is; it bounds what an unclosed one costs. */
const MAX_INLINE = 2_000;

const ahead = (cx: InlineContext, pos: number) => cx.slice(pos, Math.min(cx.end, pos + MAX_INLINE));
const before = (cx: InlineContext, pos: number) => (pos > cx.offset ? cx.slice(pos - 1, pos) : '');

/** An element with a mark of `open` characters before its text and `close` after. */
function marked(
	cx: InlineContext,
	name: string,
	from: number,
	to: number,
	open: number,
	close: number
) {
	const marks: Element[] = [cx.elt(`${name}Mark`, from, from + open)];
	if (close > 0) marks.push(cx.elt(`${name}Mark`, to - close, to));
	return cx.addElement(cx.elt(name, from, to, marks));
}

const highlight = { resolve: 'Highlight', mark: 'HighlightMark' };
const noteLink = new RegExp(`^${NOTE_LINK.source}`);
const TAG = /^#[\p{L}_][\p{L}\p{N}_\-/]*/u;
/** Pandoc's rules for dollars, as `math-text.ts` has them: `$5 to $10` is text. */
const MATH =
	/^(?:\$\$(?!\$)(?:\\.|[^\\])+?\$\$(?!\$)|\$(?![\s$])(?:\\.|[^\\$])*?(?:\\.|[^\\$\s])\$(?![\d$]))/s;

/** The front matter, which is not markdown: a fence or a `$$` in it opens nothing. */
function frontMatter(cx: BlockContext): boolean {
	if (cx.lineStart !== 0) return false;
	// The text being parsed: public in the parser, not in its types.
	const { input } = cx as BlockContext & { input: { read(from: number, to: number): string } };
	const end = frontMatterEnd({ sliceString: (from, to = 0) => input.read(from, to) });
	if (end === 0) return false;
	while (cx.lineStart < end && cx.nextLine());
	cx.addElement(cx.elt('FrontMatter', 0, end));
	return true;
}

/** The lines of `$$` math. It runs to its closing line, or to the end, as in the reader. */
const MATH_FENCE = /^\$\$+[^$]*$/;

function mathBlock(cx: BlockContext, line: Line): boolean {
	if (!MATH_FENCE.test(line.text.slice(line.pos))) return false;
	const from = cx.lineStart + line.pos;
	const { depth } = cx;
	// How many of the blocks around it a line continues: public in the parser, not in its types.
	const inside = line as Line & { depth: number };
	while (cx.nextLine() && inside.depth >= depth) {
		if (/^\s*\$\$+\s*$/.test(line.text.slice(line.basePos))) {
			cx.nextLine();
			break;
		}
	}
	cx.addElement(cx.elt('BlockMath', from, cx.prevLineEnd()));
	return true;
}

export const obsidianSyntax: MarkdownConfig = {
	defineNodes: [
		{ name: 'FrontMatter', block: true },
		{ name: 'BlockMath', block: true },
		...['Highlight', 'NoteLink', 'InlineMath', 'Footnote', 'Tag', 'Hidden'].flatMap((name) => [
			name,
			`${name}Mark`
		])
	],
	// Neither the reader nor Obsidian has these: `~a~` strikes through and `:a:` is text.
	remove: ['Subscript', 'Superscript', 'Emoji'],
	parseBlock: [
		{ name: 'FrontMatter', before: 'LinkReference', parse: frontMatter },
		{
			name: 'BlockMath',
			before: 'FencedCode',
			parse: mathBlock,
			endLeaf: (_, line) => MATH_FENCE.test(line.text.slice(line.pos))
		}
	],
	parseInline: [
		{
			name: 'NoteLink',
			before: 'Link',
			parse(cx, next, pos) {
				if (next !== BRACKET && next !== BANG) return -1;
				const found = noteLink.exec(ahead(cx, pos));
				if (!found || !(found[2] || found[3])) return -1;
				const open = found[1].length + 2;
				return marked(cx, 'NoteLink', pos, pos + found[0].length, open, 2);
			}
		},
		{
			name: 'Footnote',
			before: 'Link',
			parse(cx, next, pos) {
				if (next !== BRACKET && next !== CARET) return -1;
				const text = ahead(cx, pos);
				const found = /^\[\^[^\]\s]+\]/.exec(text) ?? /^\^\[[^[\]\n]+\]/.exec(text);
				return found ? marked(cx, 'Footnote', pos, pos + found[0].length, 2, 1) : -1;
			}
		},
		{
			name: 'InlineMath',
			before: 'Escape',
			parse(cx, next, pos) {
				if (next !== DOLLAR || before(cx, pos) === '$') return -1;
				const found = MATH.exec(ahead(cx, pos));
				return found ? marked(cx, 'InlineMath', pos, pos + found[0].length, 1, 1) : -1;
			}
		},
		{
			name: 'Highlight',
			after: 'Emphasis',
			parse(cx, next, pos) {
				if (next !== EQUALS || cx.char(pos + 1) !== EQUALS || cx.char(pos + 2) === EQUALS)
					return -1;
				if (before(cx, pos) === '=') return -1;
				const opens = /\S/.test(cx.slice(pos + 2, Math.min(pos + 3, cx.end)));
				const closes = /\S/.test(before(cx, pos));
				return cx.addDelimiter(highlight, pos, pos + 2, opens, closes);
			}
		},
		{
			// One `~` strikes text through too, which the parser has only for two.
			name: 'SingleTilde',
			before: 'Strikethrough',
			parse(cx, next, pos) {
				if (next !== TILDE || before(cx, pos) === '~') return -1;
				const found = /^~(?![~\s])[^~\n]*(?<!\s)~(?!~)/.exec(ahead(cx, pos));
				return found ? marked(cx, 'Strikethrough', pos, pos + found[0].length, 1, 1) : -1;
			}
		},
		{
			name: 'Hidden',
			parse(cx, next, pos) {
				if (next !== PERCENT || cx.char(pos + 1) !== PERCENT) return -1;
				const found = /^%%.*?%%/s.exec(ahead(cx, pos));
				return found ? marked(cx, 'Hidden', pos, pos + found[0].length, 2, 2) : -1;
			}
		},
		{
			name: 'Tag',
			parse(cx, next, pos) {
				if (next !== HASH || !/^[\s(]?$/.test(before(cx, pos))) return -1;
				const found = TAG.exec(ahead(cx, pos));
				return found ? marked(cx, 'Tag', pos, pos + found[0].length, 1, 0) : -1;
			}
		}
	]
};
