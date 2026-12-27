/**
 * The outline of a note being edited: its headings read from the markdown, and the editor's side
 * of going to one. It loads with CodeMirror, so only when someone edits.
 */
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorView } from '@codemirror/view';
import { FRONTMATTER, WIKILINK } from '#lib/markdown/link-syntax.ts';
import { REACHED_PX, type TextHeading } from './outline.ts';

const HEADING = /^(?:ATX|Setext)Heading([1-6])$/;

/**
 * The parser without what goes inside a line: it finds the headings of a note of any size in
 * milliseconds, while a paragraph of thousands of links takes the whole one seconds.
 */
const blocks = markdown({
	base: markdownLanguage,
	addKeymap: false,
	completeHTMLTags: false,
	extensions: {
		remove: [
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
		]
	}
}).language.parser;

/** The most characters of one heading that are read. */
const MAX_HEADING_CHARS = 1000;

const FOOTNOTE = /\[\^[^\]\s]+\]/g;

/** A part of a heading's markdown and the words the reader shows in its place. */
interface Cut {
	from: number;
	to: number;
	words: string;
}

/** Parts of a heading's markdown that the reader does not show as text. */
const HIDDEN = new Set([
	'EmphasisMark',
	'CodeMark',
	'StrikethroughMark',
	'LinkMark',
	'LinkLabel',
	'LinkTitle',
	'URL',
	'HTMLTag',
	'Comment'
]);

/** The syntax of Obsidian that the markdown parser reads as text, as the reader shows it. */
function plain(text: string): string {
	return text
		.replace(/%%.*?%%/g, '')
		.replace(/==(?=\S)([^=]+)==/g, '$1')
		.replace(/\$(?=\S)([^$]+)\$/g, '$1')
		.replace(/\s\^[\w-]+\s*$/, '')
		.replace(/\s+/g, ' ')
		.trim();
}

/** In front of a heading's own markdown, so that a `- ` or a `#` at its start stays text. */
const LEAD = 'x ';

/** The words the reader shows for a heading's own markdown (without its `##`). */
function headingWords(markdown: string): string {
	const source = LEAD + markdown.trim().slice(0, MAX_HEADING_CHARS);
	// What the parser would read as other links: wikilinks, and footnote marks, which go.
	const whole: Cut[] = [
		...[...source.matchAll(WIKILINK)].map((link) => ({
			from: link.index,
			to: link.index + link[0].length,
			words: link[3]?.trim() || [link[1], link[2]].flatMap((part) => part?.trim() || []).join(' › ')
		})),
		...[...source.matchAll(FOOTNOTE)].map((mark) => ({
			from: mark.index,
			to: mark.index + mark[0].length,
			words: ''
		}))
	];
	const cuts = [...whole];
	markdownLanguage.parser.parse(source).iterate({
		enter({ name, from, to }) {
			if (whole.some((cut) => from >= cut.from && from < cut.to)) return;
			if (HIDDEN.has(name)) cuts.push({ from, to, words: '' });
			// `\*` is a star: only the backslash goes.
			if (name === 'Escape') cuts.push({ from, to: from + 1, words: '' });
		}
	});
	let text = '';
	let at = LEAD.length;
	for (const cut of cuts.sort((a, b) => a.from - b.from)) {
		if (cut.from < at) continue;
		text += source.slice(at, cut.from) + cut.words;
		at = cut.to;
	}
	return plain(text + source.slice(at));
}

/** The headings of a note's markdown, with the words the reader shows for each. */
export function textHeadings(content: string): TextHeading[] {
	const block = FRONTMATTER.exec(content)?.[0] ?? '';
	const body = content.slice(block.length);
	const headings: TextHeading[] = [];
	let line = block.split('\n').length;
	let counted = 0;

	blocks.parse(body).iterate({
		enter(node) {
			const depth = HEADING.exec(node.name)?.[1];
			if (!depth) return;
			for (; counted < node.from; counted++) if (body[counted] === '\n') line++;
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
			const text = headingWords(own);
			if (text) headings.push({ depth: Number(depth), text, line });
			return false;
		}
	});
	return headings;
}

/** The index of the last heading at or above the first line in view, or -1 above the first one. */
export function reachedLine(view: EditorView, headings: TextHeading[]): number {
	const height = REACHED_PX - view.documentTop;
	if (height < 0) return -1;
	const line = view.state.doc.lineAt(view.lineBlockAtHeight(height).from).number;
	return headings.findLastIndex((heading) => heading.line <= line);
}

/** How far below the top of the window a line goes: as far as a heading a link leads to. */
const LINE_TOP_PX = 96;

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
	if (!matchMedia('(pointer: coarse)').matches) view.contentDOM.focus({ preventScroll: true });

	let left = MAX_CORRECTIONS;
	const scroll = () => {
		if (!view.dom.isConnected) return;
		const away = view.documentTop + view.lineBlockAt(from).top - LINE_TOP_PX;
		const before = window.scrollY;
		if (Math.abs(away) >= 1) window.scrollBy({ top: away, behavior: 'instant' });
		// Two frames without a change: the lines around it are drawn. The page's end stops it too.
		left = window.scrollY === before ? Math.min(left - 1, 1) : left - 1;
		if (left > 0) requestAnimationFrame(scroll);
	};
	scroll();
}
