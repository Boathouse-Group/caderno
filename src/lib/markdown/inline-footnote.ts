import type { Code, Construct, Extension, State, TokenizeContext } from 'micromark-util-types';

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
 */
const inlineFootnoteConstruct: Construct = {
	name: 'inlineFootnote',
	tokenize: tokenizeInlineFootnote
};

function tokenizeInlineFootnote(
	this: TokenizeContext,
	effects: Parameters<Construct['tokenize']>[0],
	ok: State,
	nok: State
): State {
	const brackets = bracketsOf(this);
	const now = () => this.now().offset;
	/** The `[` this scan has passed and not yet closed, by offset, and whether a `^` opened it. */
	const open: number[] = [];
	const footnote: boolean[] = [];
	/** The inline footnotes inside this one and their depth, recorded once it closes. */
	const inner: [number, number][] = [];
	let depth = 0;
	let footnotesOpen = 0;
	let previous: Code = null;

	return start;

	function start(code: Code): State | undefined {
		effects.enter('inlineFootnote');
		effects.enter('inlineFootnoteMarker');
		effects.consume(code);
		return bracket;
	}

	function bracket(code: Code): State | undefined {
		if (code !== LEFT_BRACKET) return nok(code);
		const at = now();
		depth = brackets.depth.get(at) ?? 0;
		if (brackets.closes.get(at) === -1 || depth >= MAX_INLINE_FOOTNOTE_DEPTH) return nok(code);
		open.push(at);
		footnote.push(true);
		footnotesOpen = 1;
		effects.consume(code);
		effects.exit('inlineFootnoteMarker');
		effects.enter('inlineFootnoteText', { contentType: 'text' });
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
				effects.exit('inlineFootnoteText');
				effects.enter('inlineFootnoteMarker');
				effects.consume(code);
				effects.exit('inlineFootnoteMarker');
				effects.exit('inlineFootnote');
				return ok;
			}
		}
		previous = code;
		effects.consume(code);
		return inside;
	}
}

/** The micromark extension for `^[text]`. */
export function inlineFootnote(): Extension {
	return { text: { [CARET]: inlineFootnoteConstruct } };
}
