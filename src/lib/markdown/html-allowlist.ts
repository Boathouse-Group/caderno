import type { Html, Nodes, Parent, Root, RootContent } from 'mdast';
import { visit } from './visit.ts';
import { flowParent, noteElement } from './note-node.ts';

/**
 * Raw HTML in a note (decision 0132). The tags below become elements; every other tag, and a
 * tag without its closing tag in the same block, stays in the note as the text it is. Nothing
 * here parses HTML: CommonMark has already cut the tags out as `html` nodes, each one is
 * matched against the tag syntax below and rebuilt as a node with only its allowed attributes,
 * and rehype-sanitize checks the result again.
 */
const ALLOWED: Record<string, readonly string[]> = {
	details: ['open'],
	summary: [],
	kbd: [],
	sub: [],
	sup: [],
	u: [],
	mark: [],
	s: [],
	del: [],
	ins: [],
	small: [],
	abbr: ['title'],
	span: []
};

/** Tags that are blocks: only where blocks may stand (the note, a quote, a list item). */
const BLOCK_TAGS = new Set(['details', 'summary']);

/** The tags that may stand in a line of text. */
export const INLINE_TAGS = new Set(Object.keys(ALLOWED).filter((tag) => !BLOCK_TAGS.has(tag)));

/**
 * A start or end tag as CommonMark writes them, tried at a `<` (sticky). Attribute names are
 * CommonMark's, so a `<` ends them: in a block of HTML, `<a <a <a …` fails at the second `<`
 * instead of reading to the end of the block from each `<a`.
 */
const TAG =
	/<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:\s+[A-Za-z_:][\w.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/y;
const ATTRIBUTE = /([A-Za-z_:][\w.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const COMMENT_START = '<!--';
const COMMENT_END = '-->';

/**
 * The comments (`<!-- … -->`) and tags of a piece of HTML, in order. Each `-->` is looked for
 * once: after a `<!--` that finds none, every later `<!--` is text without looking again.
 */
function* htmlTokens(
	value: string
): Generator<{ start: number; whole: string; comment: boolean; match?: RegExpExecArray }> {
	let commentsClose = true;
	for (let at = value.indexOf('<'); at !== -1; at = value.indexOf('<', at + 1)) {
		if (value.startsWith(COMMENT_START, at)) {
			const end = commentsClose ? value.indexOf(COMMENT_END, at + COMMENT_START.length) : -1;
			if (end === -1) {
				commentsClose = false;
				continue;
			}
			const whole = value.slice(at, end + COMMENT_END.length);
			yield { start: at, whole, comment: true };
			at = end + COMMENT_END.length - 1;
			continue;
		}
		TAG.lastIndex = at;
		const match = TAG.exec(value);
		if (!match) continue;
		yield { start: at, whole: match[0], comment: false, match };
		at += match[0].length - 1;
	}
}

/** The text of a piece of HTML without its comments. */
function withoutHtmlComments(value: string): string {
	let out = '';
	let last = 0;
	for (const token of htmlTokens(value)) {
		if (!token.comment) continue;
		out += value.slice(last, token.start);
		last = token.start + token.whole.length;
	}
	return out + value.slice(last);
}

type Token =
	| { kind: 'open'; name: string; attributes: Record<string, string | true>; source: string }
	| { kind: 'close'; name: string; source: string }
	| { kind: 'break' }
	| { kind: 'text'; value: string }
	| { kind: 'node'; node: RootContent };

function attributesOf(source: string, name: string): Record<string, string | true> {
	const allowed = ALLOWED[name] ?? [];
	const out: Record<string, string | true> = {};
	for (const match of source.matchAll(ATTRIBUTE)) {
		const key = match[1].toLowerCase();
		if (!allowed.includes(key)) continue;
		out[key] = key === 'open' ? true : (match[2] ?? match[3] ?? match[4] ?? '');
	}
	return out;
}

/** The tokens of one `html` node: allowed tags, and everything else as text. */
function tokensOf(node: Html, inFlow: boolean): Token[] {
	const tokens: Token[] = [];
	const value = node.value;
	let last = 0;
	const text = (end: number) => {
		if (end > last) tokens.push({ kind: 'text', value: value.slice(last, end) });
	};
	for (const { start, whole, comment, match } of htmlTokens(value)) {
		if (comment || !match) {
			// A comment hides its text, as in HTML.
			text(start);
			last = start + whole.length;
			continue;
		}
		const [, slash, rawName, attributes, selfClosing] = match;
		const name = rawName.toLowerCase();
		if (name === 'br') {
			if (slash) continue;
			text(start);
			tokens.push({ kind: 'break' });
		} else if (name === 'summary' && !inFlow) {
			// A `summary` within a line has no `details` around it: its tags go, its words stay.
			text(start);
		} else if (!(name in ALLOWED) || (!inFlow && BLOCK_TAGS.has(name))) {
			continue;
		} else if (slash) {
			if (attributes.trim() || selfClosing) continue;
			text(start);
			tokens.push({ kind: 'close', name, source: whole });
		} else {
			if (selfClosing) continue;
			text(start);
			tokens.push({
				kind: 'open',
				name,
				attributes: attributesOf(attributes, name),
				source: whole
			});
		}
		last = start + whole.length;
	}
	text(value.length);
	if (!inFlow) return tokens;
	// In a block of HTML, the line breaks next to the tags only separate them.
	return tokens
		.map((t) =>
			t.kind === 'text' ? { ...t, value: t.value.replace(/^[ \t]*\r?\n|\r?\n[ \t]*$/g, '') } : t
		)
		.filter((t) => t.kind !== 'text' || t.value !== '');
}

/**
 * How deep allowed tags nest. Every later pass walks the tree recursively, and a stack of
 * thousands of tags would overflow it; a tag below this depth is text, with its end tag.
 */
export const MAX_HTML_DEPTH = 50;

/**
 * Each start tag needs its end tag, properly nested; a tag left without one is text. A
 * `summary` also needs a `details` around it that renders, as in HTML, where a `summary`
 * belongs only to its `details`: without one, its tags go and its words stay.
 */
function pair(tokens: Token[]): Token[] {
	const open: number[] = [];
	const paired = new Set<number>();
	const tooDeep = new Set<number>();
	/** Each paired `summary`'s start and end tags, with the start tag it stood in. */
	const summaries: { start: number; end: number; within?: number }[] = [];
	tokens.forEach((token, index) => {
		if (token.kind === 'open') {
			if (open.length >= MAX_HTML_DEPTH) tooDeep.add(index);
			open.push(index);
		}
		if (token.kind !== 'close') return;
		const top = open.at(-1);
		const start = top === undefined ? undefined : tokens[top];
		if (top !== undefined && start?.kind === 'open' && start.name === token.name) {
			open.pop();
			if (tooDeep.has(top)) return;
			paired.add(top).add(index);
			if (token.name === 'summary') summaries.push({ start: top, end: index, within: open.at(-1) });
		}
	});
	for (const { start, end, within } of summaries) {
		const around = within === undefined ? undefined : tokens[within];
		if (around?.kind === 'open' && around.name === 'details' && paired.has(within!)) continue;
		paired.delete(start);
		paired.delete(end);
	}
	return tokens.flatMap((token, index): Token[] => {
		if ((token.kind === 'open' || token.kind === 'close') && !paired.has(index)) {
			// A `summary` outside a `details` that renders loses its tags and keeps its words.
			return token.name === 'summary' ? [] : [{ kind: 'text', value: token.source }];
		}
		return [token];
	});
}

/** Turns the paired tokens into nodes, each element holding what stood between its tags. */
function build(tokens: Token[]): RootContent[] {
	const root: RootContent[] = [];
	const stack: RootContent[][] = [root];
	for (const token of tokens) {
		const current = stack[stack.length - 1];
		if (token.kind === 'node') {
			current.push(token.node);
		} else if (token.kind === 'break') {
			current.push({ type: 'break' });
		} else if (token.kind === 'text') {
			const previous = current.at(-1);
			if (previous?.type === 'text') previous.value += token.value;
			else current.push({ type: 'text', value: token.value });
		} else if (token.kind === 'open') {
			const element = noteElement(token.name, { ...token.attributes }, []);
			current.push(element);
			stack.push(element.children);
		} else {
			stack.pop();
		}
	}
	return root;
}

const PHRASING = new Set(['text', 'break', 'inlineCode', 'emphasis', 'strong', 'delete', 'link']);

/**
 * Text left among blocks (the words inside a `details`, an inline tag on a line of its own) goes
 * in a paragraph, as text between blocks does in markdown.
 */
function wrapRuns(nodes: RootContent[]): RootContent[] {
	const out: RootContent[] = [];
	let run: RootContent[] = [];
	const flush = () => {
		const blank = run.every((n) => n.type === 'text' && !n.value.trim());
		if (!blank) out.push({ type: 'paragraph', children: run as never });
		run = [];
	};
	for (const node of nodes) {
		const block =
			node.type === 'noteElement'
				? BLOCK_TAGS.has(String(node.data?.hName))
				: !PHRASING.has(node.type);
		if (block) {
			flush();
			if (node.type === 'noteElement' && node.data?.hName === 'details') {
				node.children = wrapRuns(node.children);
			}
			out.push(node);
		} else {
			run.push(node);
		}
	}
	flush();
	return out;
}

function rewrite(parent: Parent): void {
	const inFlow = flowParent(parent);
	const tokens: Token[] = [];
	for (const child of parent.children) {
		if (child.type !== 'html') {
			tokens.push({ kind: 'node', node: child });
			continue;
		}
		const own = tokensOf(child, inFlow);
		if (inFlow && own.every((t) => t.kind === 'text')) {
			// A block of HTML with no allowed tag: its text as written, in a paragraph of its own.
			const value = withoutHtmlComments(child.value);
			if (value.trim()) {
				tokens.push({
					kind: 'node',
					node: { type: 'paragraph', children: [{ type: 'text', value }] }
				});
			}
			continue;
		}
		for (const token of own) tokens.push(token);
	}
	const built = build(pair(tokens));
	parent.children = inFlow ? wrapRuns(built) : built;
}

/** Applies the allowlist to every `html` node of the tree. */
export function allowHtml(tree: Root): void {
	const parents: Parent[] = [];
	visit(tree, (node: Nodes) => {
		if ('children' in node && node.children.some((child) => child.type === 'html')) {
			parents.push(node);
		}
	});
	for (const parent of parents) rewrite(parent);
}
