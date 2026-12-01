import type {
	Code,
	Construct,
	Event,
	Extension,
	Point,
	State,
	Token,
	TokenizeContext
} from 'micromark-util-types';
import { markdownLineEnding } from 'micromark-util-character';

declare module 'micromark-util-types' {
	interface TokenTypeMap {
		inlineFootnote: 'inlineFootnote';
		inlineFootnoteMarker: 'inlineFootnoteMarker';
		inlineFootnoteText: 'inlineFootnoteText';
	}
}

const CARET = 94;
const LEFT_BRACKET = 91;
const RIGHT_BRACKET = 93;

/** How deep inline footnotes nest; a `^[` deeper than this is text. */
export const MAX_INLINE_FOOTNOTE_DEPTH = 4;

/**
 * What the scans of one parse learnt about the note's brackets, by offset in the note: where
 * each `[` closes (-1 when nothing closes it in its text), and how deep the inline footnote
 * that a `^[` opens stands inside others. A scan that runs to the end of a paragraph records
 * every `[` it passed, so a later `^[` there is decided at once: a paragraph of unclosed `^[`
 * is read once, not once per `^[`. Brackets pair by their characters alone, so where a `[`
 * closes does not depend on where a scan started.
 */
interface Brackets {
	closes: Map<number, number>;
	depth: Map<number, number>;
}

const parses = new WeakMap<object, Brackets>();

function bracketsOf(context: TokenizeContext): Brackets {
	let brackets = parses.get(context.parser);
	if (!brackets) {
		brackets = { closes: new Map(), depth: new Map() };
		parses.set(context.parser, brackets);
	}
	return brackets;
}

/**
 * `^[text]`, Obsidian's inline footnote, as micromark-extension-inline-footnote reads it (the
 * same tokens, for mdast-util-inline-footnote): brackets inside pair up, and the text is
 * parsed as markdown. Unlike that extension, it takes time in proportion to the text.
 *
 * The construct starts at the `[` after a `^` of plain text, and `resolveTo` moves that `^`
 * from the text into the footnote's marker. A construct on `^` itself would cut the text at
 * each `^` that opens nothing, and micromark merges such cut text again in time that grows
 * with the square of the note.
 */
const inlineFootnoteConstruct: Construct = {
	name: 'inlineFootnote',
	previous: (code) => code === CARET,
	tokenize: tokenizeInlineFootnote,
	resolveTo: withCaret
};

/** The `^` before a `[`, when it ends a piece of plain text and can move into the marker. */
function caretBefore(events: Event[]): Token | undefined {
	const last = events.at(-1);
	if (!last || last[0] !== 'exit' || last[1].type !== 'data') return undefined;
	const data = last[1];
	if (data.end._bufferIndex < 1 || data.end.offset <= data.start.offset) return undefined;
	return data;
}

function oneBack(point: Point): Point {
	return {
		...point,
		column: point.column - 1,
		offset: point.offset - 1,
		_bufferIndex: point._bufferIndex - 1
	};
}

/** Moves the `^` from the plain text before the footnote into its first marker. */
function withCaret(events: Event[]): Event[] {
	const footnote = events[events.length - 1][1];
	let at = events.length - 1;
	while (events[at][0] !== 'enter' || events[at][1] !== footnote) at--;
	const data = events[at - 1][1];
	const marker = events[at + 1][1];
	footnote.start = oneBack(footnote.start);
	marker.start = { ...footnote.start };
	data.end = oneBack(data.end);
	if (data.end.offset === data.start.offset) events.splice(at - 2, 2);
	return events;
}

function tokenizeInlineFootnote(
	this: TokenizeContext,
	effects: Parameters<Construct['tokenize']>[0],
	ok: State,
	nok: State
): State {
	const brackets = bracketsOf(this);
	const now = () => this.now().offset;
	const afterCaret = () => this.previous === CARET && caretBefore(this.events) !== undefined;
	/** The `[` this scan has passed and not yet closed, by offset, and whether a `^` opened it. */
	const open: number[] = [];
	const footnote: boolean[] = [];
	/** The inline footnotes inside this one and their depth, recorded once it closes. */
	const inner: [number, number][] = [];
	let depth = 0;
	let footnotesOpen = 0;
	let previous: Code = null;
	/**
	 * The text is split as a paragraph's is, into linked chunks of one line each, so that
	 * micromark can hand its events back to the paragraph's lines.
	 */
	let chunk: Token | undefined;
	let lastChunk: Token | undefined;

	return bracket;

	function bracket(code: Code): State | undefined {
		if (code !== LEFT_BRACKET || !afterCaret()) return nok(code);
		const at = now();
		depth = brackets.depth.get(at) ?? 0;
		if (brackets.closes.get(at) === -1 || depth >= MAX_INLINE_FOOTNOTE_DEPTH) return nok(code);
		open.push(at);
		footnote.push(true);
		footnotesOpen = 1;
		effects.enter('inlineFootnote');
		effects.enter('inlineFootnoteMarker');
		effects.consume(code);
		effects.exit('inlineFootnoteMarker');
		return inside;
	}

	function inside(code: Code): State | undefined {
		if (code === null) {
			for (const at of open) brackets.closes.set(at, -1);
			return nok(code);
		}
		if (code === LEFT_BRACKET) {
			const at = now();
			const opens = previous === CARET;
			if (opens) inner.push([at, depth + footnotesOpen]);
			open.push(at);
			footnote.push(opens);
			if (opens) footnotesOpen++;
		} else if (code === RIGHT_BRACKET) {
			// `^[]` is text: micromark takes no token without characters.
			if (previous === null) return nok(code);
			brackets.closes.set(open.pop() as number, now());
			if (footnote.pop()) footnotesOpen--;
			if (open.length === 0) {
				for (const [at, level] of inner) brackets.depth.set(at, level);
				if (chunk) effects.exit('inlineFootnoteText');
				effects.enter('inlineFootnoteMarker');
				effects.consume(code);
				effects.exit('inlineFootnoteMarker');
				effects.exit('inlineFootnote');
				return ok;
			}
		}
		if (!chunk) {
			chunk = effects.enter('inlineFootnoteText', { contentType: 'text', previous: lastChunk });
			if (lastChunk) lastChunk.next = chunk;
		}
		previous = code;
		effects.consume(code);
		if (markdownLineEnding(code)) {
			effects.exit('inlineFootnoteText');
			lastChunk = chunk;
			chunk = undefined;
		}
		return inside;
	}
}

/** The micromark extension for `^[text]`. */
export function inlineFootnote(): Extension {
	return { text: { [LEFT_BRACKET]: inlineFootnoteConstruct } };
}
