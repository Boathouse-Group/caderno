import type {
	Code,
	Construct,
	Extension,
	State,
	Token,
	TokenizeContext
} from 'micromark-util-types';
import { math } from 'micromark-extension-math';
import { asciiDigit, markdownLineEnding, markdownSpace } from 'micromark-util-character';

const DOLLAR = 36;
const BACKSLASH = 92;

/**
 * Math in text with Pandoc's rules for dollars, which Obsidian follows, so prices stay text:
 * `$` must be followed by a character that is not a space, the closing `$` must follow one and
 * must not be followed by a digit (`$5 to $10` is text). `$$…$$` inside a line is math too. A
 * backslash keeps the next character inside the math (`$\$5$`).
 */
const mathText: Construct = {
	name: 'mathText',
	tokenize: tokenizeMathText,
	previous
};

/**
 * Where a single `$` scan ran to the end of the text without finding its closing `$`, per
 * tokenizer (one text, in practice a paragraph). Every other single `$` inside that stretch
 * would run the same way from its own position, so it is turned down at once: a paragraph of
 * unclosed dollars (`$5 and $6 and …`) is read once, not once per dollar.
 */
const unclosed = new WeakMap<TokenizeContext, { from: number; to: number }>();

function tokenizeMathText(
	this: TokenizeContext,
	effects: Parameters<Construct['tokenize']>[0],
	ok: State,
	nok: State
): State {
	// Arrow functions keep `this`, which the states below (function declarations) do not have.
	const failure = () => unclosed.get(this);
	const fail = () => unclosed.set(this, { from, to: this.now().offset });
	const from = this.now().offset;
	let sizeOpen = 0;
	let size = 0;
	let previousCode: Code = null;
	let token: Token;

	return start;

	function start(code: Code): State | undefined {
		effects.enter('mathText');
		effects.enter('mathTextSequence');
		return sequenceOpen(code);
	}

	function sequenceOpen(code: Code): State | undefined {
		if (code === DOLLAR && sizeOpen < 2) {
			effects.consume(code);
			sizeOpen++;
			return sequenceOpen;
		}
		if (code === DOLLAR) return nok(code);
		effects.exit('mathTextSequence');
		if (code === null) return nok(code);
		if (sizeOpen === 1 && (markdownSpace(code) || markdownLineEnding(code))) return nok(code);
		const failed = failure();
		if (sizeOpen === 1 && failed && from >= failed.from && from < failed.to) return nok(code);
		return between(code);
	}

	function between(code: Code): State | undefined {
		if (code === null) {
			if (sizeOpen === 1) fail();
			return nok(code);
		}
		if (code === DOLLAR && closes()) {
			token = effects.enter('mathTextSequence');
			size = 0;
			return sequenceClose(code);
		}
		if (markdownLineEnding(code)) {
			effects.enter('lineEnding');
			effects.consume(code);
			effects.exit('lineEnding');
			previousCode = code;
			return between;
		}
		effects.enter('mathTextData');
		return data(code);
	}

	/** A `$` here may close the math: not after a space for single dollars. */
	function closes(): boolean {
		return sizeOpen === 2 || !(markdownSpace(previousCode) || markdownLineEnding(previousCode));
	}

	function data(code: Code): State | undefined {
		if (code === null || markdownLineEnding(code) || (code === DOLLAR && closes())) {
			effects.exit('mathTextData');
			return between(code);
		}
		if (code === BACKSLASH) {
			effects.consume(code);
			previousCode = code;
			return escaped;
		}
		effects.consume(code);
		previousCode = code;
		return data;
	}

	function escaped(code: Code): State | undefined {
		if (code === null || markdownLineEnding(code)) return data(code);
		effects.consume(code);
		previousCode = code;
		return data;
	}

	function sequenceClose(code: Code): State | undefined {
		if (code === DOLLAR) {
			effects.consume(code);
			size++;
			return sequenceClose;
		}
		if (size === sizeOpen && !(sizeOpen === 1 && asciiDigit(code))) {
			effects.exit('mathTextSequence');
			effects.exit('mathText');
			return ok(code);
		}
		// Not a closing sequence: its dollars are part of the math.
		token.type = 'mathTextData';
		previousCode = DOLLAR;
		return data(code);
	}
}

/** A `$` right after another `$` never opens math, unless that one was escaped. */
function previous(this: TokenizeContext, code: Code): boolean {
	return code !== DOLLAR || this.events[this.events.length - 1][1].type === 'characterEscape';
}

/** `micromark-extension-math` for `$$` blocks, with the inline rules above. */
export function obsidianMath(): Extension {
	return { ...math(), text: { [DOLLAR]: mathText } };
}
