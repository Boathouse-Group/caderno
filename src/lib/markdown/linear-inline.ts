import type {
	Code,
	Construct,
	Effects,
	Event,
	Extension,
	Point,
	State,
	Token,
	TokenizeContext,
	TokenType
} from 'micromark-util-types';
import {
	markdownLineEndingOrSpace,
	unicodePunctuation,
	unicodeWhitespace
} from 'micromark-util-character';
import type { Processor } from 'unified';

declare module 'micromark-util-types' {
	interface TokenTypeMap {
		strikethrough: 'strikethrough';
		strikethroughSequence: 'strikethroughSequence';
		strikethroughSequenceTemporary: 'strikethroughSequenceTemporary';
		strikethroughText: 'strikethroughText';
		highlight: 'highlight';
		highlightSequence: 'highlightSequence';
		highlightSequenceTemporary: 'highlightSequenceTemporary';
		highlightText: 'highlightText';
	}
}

/*
 * Emphasis, strong, strikethrough, highlights and literal autolinks, read as micromark and its
 * extensions read them (the same trees), once from left to right (decision 0145).
 *
 * - The same tokenizers make the same sequence tokens. The original constructs are disabled.
 * - One resolver per kind pairs the sequences of that kind with stacks of open sequences, in the
 *   order and with the rules of the original resolver, resolves the kinds inside each pair in
 *   the order micromark resolves a span, and builds the new event list once.
 * - A last construct of the text takes a character where every other construct failed, with the
 *   plain text after it, and adds it to the plain text before it, as micromark joins them later.
 * - The literal autolinks run the original tokenizers, which look for an open label start
 *   before them. Ours answer that from micromark's own stack of label starts.
 *
 * The code follows micromark 4.0.3, micromark-core-commonmark 2.0.4 (attention), micromark-
 * extension-gfm-strikethrough 2.1.0, micromark-extension-highlight-mark 1.2.0 and
 * micromark-extension-gfm-autolink-literal 2.1.0. `linear-inline.spec.ts` compares the trees with theirs on generated
 * inputs, and fails when one of those versions changes, so that this code is read again then.
 */

const ASTERISK = 42;
const EQUALS = 61;
const UNDERSCORE = 95;
const TILDE = 126;

const WHITESPACE = 1;
const PUNCTUATION = 2;

/** micromark-util-classify-character. */
function classify(code: Code): number | undefined {
	if (code === null || markdownLineEndingOrSpace(code) || unicodeWhitespace(code)) {
		return WHITESPACE;
	}
	if (unicodePunctuation(code)) return PUNCTUATION;
	return undefined;
}

const ATTENTION = 0;
const STRIKETHROUGH = 1;
const HIGHLIGHT = 2;
type Kind = typeof ATTENTION | typeof STRIKETHROUGH | typeof HIGHLIGHT;

/** The original construct of each kind, by name, and the tokens of each kind. */
const KINDS = [
	{ name: 'attention', sequence: 'attentionSequence' },
	{
		name: 'strikethrough',
		sequence: 'strikethroughSequenceTemporary',
		paired: 'strikethroughSequence',
		group: 'strikethrough',
		text: 'strikethroughText'
	},
	{
		name: 'highlight',
		sequence: 'highlightSequenceTemporary',
		paired: 'highlightSequence',
		group: 'highlight',
		text: 'highlightText'
	}
] as const;

const KIND_OF_NAME = new Map<string, Kind>([
	['attention', ATTENTION],
	['strikethrough', STRIKETHROUGH],
	['highlight', HIGHLIGHT]
]);

const KIND_OF_SEQUENCE = new Map<string, Kind>([
	['attentionSequence', ATTENTION],
	['strikethroughSequenceTemporary', STRIKETHROUGH],
	['highlightSequenceTemporary', HIGHLIGHT]
]);

/** Whether this parser has the original construct `name` at `code`: ours stand in only for it. */
const present = new WeakMap<object, Map<string, boolean>>();

function hasOriginal(context: TokenizeContext, code: number, name: string): boolean {
	let known = present.get(context.parser);
	if (!known) {
		known = new Map();
		present.set(context.parser, known);
	}
	let found = known.get(name);
	if (found === undefined) {
		const list = context.parser.constructs.text[code];
		found = (Array.isArray(list) ? list : list ? [list] : []).some((c) => c.name === name);
		known.set(name, found);
	}
	return found;
}

/** micromark's attention tokenizer: a run of `*` or `_`, and whether it can open or close. */
function tokenizeAttention(this: TokenizeContext, effects: Effects, ok: State): State {
	const markers = this.parser.constructs.attentionMarkers.null ?? [];
	const previous = this.previous;
	const before = classify(previous);
	let marker: Code;

	return start;

	function start(code: Code): State | undefined {
		marker = code;
		effects.enter('attentionSequence');
		return inside(code);
	}

	function inside(code: Code): State | undefined {
		if (code === marker) {
			effects.consume(code);
			return inside;
		}
		const token = effects.exit('attentionSequence');
		const after = classify(code);
		const open =
			!after ||
			(after === PUNCTUATION && Boolean(before)) ||
			(markers.includes(code) && code !== ASTERISK && code !== UNDERSCORE);
		const close =
			!before ||
			(before === PUNCTUATION && Boolean(after)) ||
			(markers.includes(previous) && previous !== ASTERISK && previous !== UNDERSCORE);
		token._open = marker === ASTERISK ? open : open && (Boolean(before) || !close);
		token._close = marker === ASTERISK ? close : close && (Boolean(after) || !open);
		return ok(code);
	}
}

/**
 * The shortest run of `~` that is a strikethrough sequence. It assumes GFM strikethrough's
 * `singleTilde` option on, its default, which remark-gfm keeps when no option is given: every
 * parser here uses remark-gfm without options (`linear-inline.spec.ts` checks it).
 */
export const STRIKETHROUGH_MIN = 1;

/**
 * The tokenizer of GFM strikethrough (`~` or `~~`) or of highlights (`==`), as
 * micromark-extension-gfm-strikethrough and micromark-extension-highlight-mark read them.
 */
function sequenceTokenizer(kind: typeof STRIKETHROUGH | typeof HIGHLIGHT) {
	const code0 = kind === STRIKETHROUGH ? TILDE : EQUALS;
	const type = KINDS[kind].sequence;
	const min = kind === STRIKETHROUGH ? STRIKETHROUGH_MIN : 2;

	return function tokenize(this: TokenizeContext, effects: Effects, ok: State, nok: State): State {
		if (!hasOriginal(this, code0, KINDS[kind].name)) return nok;
		const previous = this.previous;
		const events = this.events;
		let size = 0;

		return start;

		function start(code: Code): State | undefined {
			if (previous === code0 && events[events.length - 1][1].type !== 'characterEscape') {
				return nok(code);
			}
			effects.enter(type);
			return more(code);
		}

		function more(code: Code): State | undefined {
			const before = classify(previous);
			if (code === code0) {
				if (size > 1) return nok(code);
				effects.consume(code);
				size++;
				return more;
			}
			if (size < min) return nok(code);
			const token = effects.exit(type);
			const after = classify(code);
			token._open = !after || (after === PUNCTUATION && Boolean(before));
			token._close = !before || (before === PUNCTUATION && Boolean(after));
			return ok(code);
		}
	};
}

/** A sequence of one of the kinds, and the pairs it took part in. */
interface Item {
	/** The index of its `enter` event in the events being resolved. */
	at: number;
	token: Token;
	kind: Kind;
	/** `*` or `_`, for attention. */
	marker: number;
	/** A pass of its kind ran over it, so what is left of it is text. */
	swept: boolean;
	/** The pairs it closed, in the order they were made. */
	closes: Pair[];
	/** The pairs it opened, in the order they were made. */
	opens: Pair[];
}

interface Pair {
	group: Token;
	open: Token;
	close: Token;
	text: Token;
}

interface Run {
	order: Kind[];
	context: TokenizeContext;
}

function length(token: Token): number {
	return token.end.offset - token.start.offset;
}

function moved(point: Point, by: number): Point {
	return {
		...point,
		column: point.column + by,
		offset: point.offset + by,
		_bufferIndex: point._bufferIndex + by
	};
}

/**
 * The stack an open sequence waits on. Attention: by marker, by whether it can close too and by
 * its length modulo 3, the things the rule of three reads. The others: by length.
 */
function stackOf(item: Item): number {
	if (item.kind !== ATTENTION) return length(item.token);
	return (
		(item.marker === ASTERISK ? 0 : 6) + (item.token._close ? 3 : 0) + (length(item.token) % 3)
	);
}

/**
 * The nearest open sequence `closer` can pair with, as the original resolvers find it by
 * walking back: the last of each stack it may pair with, the nearest of those.
 */
function opener(stacks: Item[][], closer: Item): Item | undefined {
	let best: Item | undefined;
	const consider = (stack: Item[] | undefined) => {
		const last = stack?.[stack.length - 1];
		if (last && (!best || last.at > best.at)) best = last;
	};
	if (closer.kind !== ATTENTION) {
		consider(stacks[length(closer.token)]);
		return best;
	}
	const size = length(closer.token);
	const base = closer.marker === ASTERISK ? 0 : 6;
	for (let close = 0; close < 2; close++) {
		for (let rest = 0; rest < 3; rest++) {
			// The rule of three: not when either can do both, the closer's length is not a multiple
			// of 3 and the sum of both lengths is.
			if ((close || closer.token._open) && size % 3 && (rest + size) % 3 === 0) continue;
			consider(stacks[base + close * 3 + rest]);
		}
	}
	return best;
}

/** Pairs `open` with `close` as the original resolver does, and records the pair on both. */
function pair(kind: Kind, open: Item, close: Item): void {
	const opening = open.token;
	const closing = close.token;
	let made: Pair;
	if (kind === ATTENTION) {
		const use = length(opening) > 1 && length(closing) > 1 ? 2 : 1;
		const strong = use > 1;
		const sequence: TokenType = strong ? 'strongSequence' : 'emphasisSequence';
		const start = moved(opening.end, -use);
		const end = moved(closing.start, use);
		const openSequence = { type: sequence, start, end: { ...opening.end } };
		const closeSequence = { type: sequence, start: { ...closing.start }, end };
		const text = {
			type: strong ? 'strongText' : 'emphasisText',
			start: { ...opening.end },
			end: { ...closing.start }
		} as const;
		const group = {
			type: strong ? 'strong' : 'emphasis',
			start: { ...openSequence.start },
			end: { ...closeSequence.end }
		} as const;
		opening.end = { ...openSequence.start };
		closing.start = { ...closeSequence.end };
		made = { group, open: openSequence, close: closeSequence, text };
	} else {
		const names = KINDS[kind];
		opening.type = names.paired;
		closing.type = names.paired;
		made = {
			group: { type: names.group, start: { ...opening.start }, end: { ...closing.end } },
			open: opening,
			close: closing,
			text: { type: names.text, start: { ...opening.end }, end: { ...closing.start } }
		};
	}
	open.opens.push(made);
	close.closes.push(made);
}

/** Takes the items after `at` off the end of `list`, in order. */
function after(list: Item[], at: number): Item[] {
	let from = list.length;
	while (from > 0 && list[from - 1].at > at) from--;
	return list.splice(from);
}

/** Two lists of items in order, as one. */
function merged(a: Item[], b: Item[]): Item[] {
	if (a.length === 0) return b;
	if (b.length === 0) return a;
	const out: Item[] = [];
	let i = 0;
	let j = 0;
	while (i < a.length || j < b.length) {
		out.push(j >= b.length || (i < a.length && a[i].at < b[j].at) ? a[i++] : b[j++]);
	}
	return out;
}

/**
 * One pass of `kind` over `items` (in order), as its resolver makes it: each closing sequence,
 * in order, pairs with the nearest open sequence it may pair with. Every sequence between them
 * is resolved again there, as a span (`resolveSpan`), and what is left of it then is text.
 * Returns the items of the other kinds that no pair covered, in order.
 */
function sweep(kind: Kind, items: Item[], run: Run): Item[] {
	const stacks: Item[][] = Array.from({ length: 12 }, () => []);
	/** The sequences of this kind not used up and not inside a pair yet, in order. */
	const waiting: Item[] = [];
	const others: Item[] = [];
	for (const item of items) {
		if (item.kind !== kind) {
			others.push(item);
			continue;
		}
		item.swept = true;
		let paired = false;
		if (item.token._close) {
			while (length(item.token) > 0) {
				const open = opener(stacks, item);
				if (!open) break;
				for (const stack of stacks) {
					while (stack.length > 0 && stack[stack.length - 1].at > open.at) stack.pop();
				}
				stacks[stackOf(open)].pop();
				resolveSpan(merged(after(waiting, open.at), after(others, open.at)), run);
				pair(kind, open, item);
				paired = true;
				// The opener is now the last that waits.
				if (kind === ATTENTION && length(open.token) > 0) {
					stacks[stackOf(open)].push(open);
				} else {
					waiting.pop();
				}
				if (kind !== ATTENTION) break;
			}
		}
		if (kind === ATTENTION ? length(item.token) > 0 : !paired) {
			waiting.push(item);
			if (item.token._open) stacks[stackOf(item)].push(item);
		}
	}
	return others;
}

/** Every kind in a span, in the order micromark resolves a span. */
function resolveSpan(items: Item[], run: Run): void {
	for (const kind of run.order) {
		if (items.length === 0) return;
		items = sweep(kind, items, run);
	}
}

/** The order of the original resolvers in a span (`insideSpan`), per parser. */
const orders = new WeakMap<object, Kind[]>();

function orderOf(context: TokenizeContext): Kind[] {
	const list = (context.parser.constructs.insideSpan.null ?? []) as Partial<Construct>[];
	let order = orders.get(list);
	if (!order) {
		order = [];
		for (const construct of list) {
			const kind = KIND_OF_NAME.get(construct.name ?? '');
			if (kind !== undefined && !order.includes(kind)) order.push(kind);
		}
		orders.set(list, order);
	}
	return order;
}

/** The sequences of the kinds in `order` that wait to be paired, in order. */
function collect(events: Event[], run: Run): Item[] {
	const items: Item[] = [];
	for (const [at, [phase, token]] of events.entries()) {
		if (phase !== 'enter') continue;
		const kind = KIND_OF_SEQUENCE.get(token.type);
		if (kind === undefined || !run.order.includes(kind)) continue;
		const marker =
			kind === ATTENTION ? run.context.sliceSerialize(token).charCodeAt(0) : Number.NaN;
		items.push({ at, token, kind, marker, swept: false, closes: [], opens: [] });
	}
	return items;
}

/** The events with each pair in place, built once; touching pieces of plain text are merged. */
function rebuild(events: Event[], items: Item[], context: TokenizeContext): Event[] {
	const out: Event[] = [];
	const text = (token: Token, from: TokenizeContext) => {
		const last = out[out.length - 1];
		if (last && isPlainText(last, out[out.length - 2])) {
			last[1].end = { ...token.end };
			return;
		}
		out.push(['enter', token, from], ['exit', token, from]);
	};
	let next = 0;
	for (let index = 0; index < events.length; index++) {
		const event = events[index];
		const item = items[next];
		if (item && item.at === index) {
			next++;
			index++;
			for (const made of item.closes) {
				out.push(
					['exit', made.text, context],
					['enter', made.close, context],
					['exit', made.close, context],
					['exit', made.group, context]
				);
			}
			// What is left of it: unpaired, or the markers of a run that its pairs did not use.
			const left =
				item.kind === ATTENTION
					? length(item.token) > 0
					: item.closes.length + item.opens.length === 0;
			if (left && item.swept) {
				item.token.type = 'data';
				text(item.token, context);
			} else if (left) {
				out.push(event, events[index]);
			}
			for (let i = item.opens.length - 1; i >= 0; i--) {
				const made = item.opens[i];
				out.push(
					['enter', made.group, context],
					['enter', made.open, context],
					['exit', made.open, context],
					['enter', made.text, context]
				);
			}
			continue;
		}
		const after = events[index + 1];
		if (event[0] === 'enter' && event[1].type === 'data' && after?.[1] === event[1]) {
			text(event[1], event[2]);
			index++;
			continue;
		}
		out.push(event);
	}
	// In place: micromark keeps a reference to a text's event list while it resolves it.
	events.length = out.length;
	for (const [index, event] of out.entries()) events[index] = event;
	return events;
}

/** The resolver of one kind over a text: pairs its sequences, the others inside its pairs. */
function resolverOf(kind: Kind) {
	return function resolveAll(events: Event[], context: TokenizeContext): Event[] {
		const run: Run = { order: orderOf(context), context };
		const items = collect(events, run);
		if (!items.some((item) => item.kind === kind)) return events;
		sweep(kind, items, run);
		return rebuild(events, items, context);
	};
}

/** A span's resolver (a link's text): every kind, in order. */
function resolveSpanAll(events: Event[], context: TokenizeContext): Event[] {
	const run: Run = { order: orderOf(context), context };
	const items = collect(events, run);
	if (items.length === 0) return events;
	resolveSpan(items, run);
	return rebuild(events, items, context);
}

const attention: Construct = {
	name: 'attentionLinear',
	tokenize: tokenizeAttention,
	resolveAll: resolverOf(ATTENTION),
	add: 'after'
};

const strikethrough: Construct = {
	name: 'strikethroughLinear',
	tokenize: sequenceTokenizer(STRIKETHROUGH),
	resolveAll: resolverOf(STRIKETHROUGH),
	add: 'after'
};

const highlight: Construct = {
	name: 'highlightLinear',
	tokenize: sequenceTokenizer(HIGHLIGHT),
	resolveAll: resolverOf(HIGHLIGHT),
	add: 'after'
};

/**
 * Plain text from a character where every construct failed up to the next character that can
 * start one, as micromark's text reads it, added to the plain text just before it.
 */
const plainText: Construct = {
	name: 'plainTextLinear',
	tokenize: tokenizePlainText,
	resolveTo: joinPlainText,
	add: 'after'
};

function tokenizePlainText(this: TokenizeContext, effects: Effects, ok: State, nok: State): State {
	const constructs = this.parser.constructs.text;

	/** micromark's own test in its text: a character some construct may start at. */
	const atBreak = (code: Code): boolean => {
		if (code === null) return true;
		const list = constructs[code];
		for (const item of Array.isArray(list) ? list : list ? [list] : []) {
			if (!item.previous || item.previous.call(this, this.previous)) return true;
		}
		return false;
	};

	return start;

	function start(code: Code): State | undefined {
		if (code === null) return nok(code);
		effects.enter('data');
		effects.consume(code);
		return data;
	}

	function data(code: Code): State | undefined {
		if (atBreak(code)) {
			effects.exit('data');
			return ok(code);
		}
		effects.consume(code);
		return data;
	}
}

/**
 * Whether `exit` ends a piece of plain text with nothing inside it (`enter` just before it); a
 * link start that came to nothing is also `data`, around its marker, and is never extended.
 */
function isPlainText(exit: Event, enter: Event | undefined): boolean {
	return (
		exit[0] === 'exit' &&
		exit[1].type === 'data' &&
		enter !== undefined &&
		enter[0] === 'enter' &&
		enter[1] === exit[1]
	);
}

function joinPlainText(events: Event[]): Event[] {
	const end = events.length;
	if (end < 4) return events;
	const before = events[end - 3];
	if (isPlainText(before, events[end - 4])) {
		before[1].end = { ...events[end - 1][1].end };
		events.length = end - 2;
	}
	return events;
}

/**
 * Whether a label start (`[` or `![`) is open: neither closed by a link nor marked as balanced
 * by a `]` that closed nothing. micromark keeps the label starts it has not closed, in order,
 * on the context (`_labelStarts`), and drops the balanced ones from the end before it reads
 * the last one; this drops them the same way, so each is dropped once.
 */
function labelOpen(context: TokenizeContext): boolean {
	const starts = context._labelStarts;
	if (!starts) return false;
	while (starts.length > 0 && starts[starts.length - 1]._balanced) starts.pop();
	return starts.length > 0;
}

/** The events the original autolink tokenizers see in place of the text's own. */
const OPEN_LABEL = Object.freeze([
	Object.freeze(['enter', Object.freeze({ type: 'labelLink' })])
]) as unknown as Event[];
const NO_EVENTS = Object.freeze([]) as unknown as Event[];

/** The original literal autolink constructs of each parser, by name. */
const autolinks = new WeakMap<object, Map<string, Construct | null>>();

function originalAutolink(context: TokenizeContext, code: number, name: string): Construct | null {
	let known = autolinks.get(context.parser);
	if (!known) {
		known = new Map();
		autolinks.set(context.parser, known);
	}
	let found = known.get(name);
	if (found === undefined) {
		const list = context.parser.constructs.text[code];
		found = (Array.isArray(list) ? list : list ? [list] : []).find((c) => c.name === name) ?? null;
		known.set(name, found);
	}
	return found;
}

/**
 * A literal autolink (`emailAutolink`, `wwwAutolink` or `protocolAutolink` of GFM, found at
 * `code`), read by the original tokenizer. That tokenizer reads the text's events only to find
 * an open label start, and it gets one event that answers the same.
 */
function literalAutolink(name: string, code: number): Construct {
	return {
		name: `${name}Linear`,
		previous(this: TokenizeContext, previous: Code): boolean {
			const original = originalAutolink(this, code, name);
			return Boolean(original?.previous?.call(this, previous));
		},
		tokenize(this: TokenizeContext, effects: Effects, ok: State, nok: State): State {
			const original = originalAutolink(this, code, name);
			if (!original) return nok;
			const events = labelOpen(this) ? OPEN_LABEL : NO_EVENTS;
			const view = Object.create(this, { events: { value: events } }) as TokenizeContext;
			return original.tokenize.call(view, effects, ok, nok);
		}
	};
}

const LOWERCASE_A = 97;
const emailAutolink = literalAutolink('emailAutolink', LOWERCASE_A);
const wwwAutolink = literalAutolink('wwwAutolink', 119);
const protocolAutolink = literalAutolink('protocolAutolink', 104);

/** The literal autolinks at each code, in GFM's order. */
function autolinkConstructs(): Record<number, Construct[]> {
	const text: Record<number, Construct[]> = {};
	const email = [...'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz+-._'].map((c) =>
		c.charCodeAt(0)
	);
	for (const code of email) text[code] = [emailAutolink];
	for (const code of [72, 104]) text[code] = [emailAutolink, protocolAutolink];
	for (const code of [87, 119]) text[code] = [emailAutolink, wwwAutolink];
	return text;
}

/**
 * The micromark extension: our constructs in place of `attention`, GFM's `strikethrough`, the
 * highlights' `highlight` and GFM's literal autolinks (each only where the parser has the
 * original), and plain text that is joined as it is read. Add it after the extensions it
 * stands in for.
 */
export function linearInline(): Extension {
	const autolink = autolinkConstructs();
	return {
		text: {
			...autolink,
			[ASTERISK]: attention,
			[UNDERSCORE]: [...autolink[UNDERSCORE], attention],
			[TILDE]: strikethrough,
			[EQUALS]: highlight,
			null: plainText
		},
		insideSpan: { null: [{ resolveAll: resolveSpanAll }] },
		disable: {
			null: [
				'attention',
				'strikethrough',
				'highlight',
				'emailAutolink',
				'wwwAutolink',
				'protocolAutolink'
			]
		}
	};
}

/** The remark plugin of `linearInline`: use it after remark-gfm and the highlights. */
export function remarkLinearInline(this: Processor): void {
	(this.data().micromarkExtensions ??= []).push(linearInline());
}
