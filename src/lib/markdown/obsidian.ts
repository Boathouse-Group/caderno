import type {
	FootnoteDefinition,
	Link,
	ListItem,
	Nodes,
	Parent,
	PhrasingContent,
	Root,
	RootContent
} from 'mdast';
import type { Processor } from 'unified';
import { SKIP, visit } from './visit.ts';
import { toString } from 'mdast-util-to-string';
import { slug } from 'github-slugger';
import type {} from 'remark-highlight-mark';
import { inlineFootnoteFromMarkdown } from 'mdast-util-inline-footnote';
import { mathFromMarkdown } from 'mdast-util-math';
import { isMountSegment } from '../notes/mount-path.ts';
import { INLINE_TAG } from './link-syntax.ts';
import { allowHtml } from './html-allowlist.ts';
import { inlineFootnote } from './inline-footnote.ts';
import { obsidianMath } from './math-text.ts';
import { noteElement, replaceChild } from './note-node.ts';

/**
 * Obsidian's syntax in the reader (decision 0131): highlights, inline footnotes, math and
 * comments, callouts, tasks with any mark, block identifiers, heading and block links, links
 * to notes as markdown links, note embeds, inline tags and the query and Bases blocks. Only
 * the display: what counts as a tag or a link for the notebook is `extract.ts`.
 */

/** The id every element of a note gets in front of its own, from the sanitiser's clobber rule. */
export const ID_PREFIX = 'user-content-';

/**
 * A wikilink as the reader shows it: `[[target#heading|alias]]`, `![[…]]` for an embed. No part
 * holds `[`, as in Obsidian, so a `[[` left open stops at the next one instead of running to
 * the end of the line from each of them.
 */
export const NOTE_LINK = /(!?)\[\[([^[\]|#\n]*)(?:#([^[\]|\n]*))?(?:\|([^[\]\n]*))?\]\]/g;
const EMBED = /!\[\[([^[\]|#\n]*)(?:#([^[\]|\n]*))?(?:\|([^[\]\n]*))?\]\]/g;
/** A file other than a note (`image.png`): its embed is out of scope and stays as it was. */
const FILE = /\.(?!md$)[A-Za-z0-9]{1,5}$/i;
export const CALLOUT = /^\[!([\w-]+)\]([+-]?)[ \t]*/;
const BLOCK_ID = /(?:^|\s)\^([A-Za-z0-9-]+)[ \t]*$/;
const OTHER_TASK = /^\[([^\s[\]])\](?:[ \t]+|$)/;

/** The callout types and their aliases (help.obsidian.md/callouts). Anything else is a note. */
const CALLOUT_TYPES: Record<string, string> = {
	note: 'note',
	abstract: 'abstract',
	summary: 'abstract',
	tldr: 'abstract',
	info: 'info',
	todo: 'todo',
	tip: 'tip',
	hint: 'tip',
	important: 'tip',
	success: 'success',
	check: 'success',
	done: 'success',
	question: 'question',
	help: 'question',
	faq: 'question',
	warning: 'warning',
	caution: 'warning',
	attention: 'warning',
	failure: 'failure',
	fail: 'failure',
	missing: 'failure',
	danger: 'danger',
	error: 'danger',
	bug: 'bug',
	example: 'example',
	quote: 'quote',
	cite: 'quote'
};

export const CALLOUT_KINDS = [...new Set(Object.values(CALLOUT_TYPES))];

/** The kind a callout's type shows as: its own, the one it is an alias of, or a note. */
export function calloutKind(type: string): string {
	const name = type.toLowerCase();
	return Object.hasOwn(CALLOUT_TYPES, name) ? CALLOUT_TYPES[name] : 'note';
}

/** The note an embed names, as the reader may see it. */
export interface Embedded {
	href: string;
	/** Its tree, ready to show; absent when it cannot be shown (a loop, too deep): a link then. */
	tree?: Root;
}

export interface ObsidianOptions {
	/** The href of the note a link target names, or null when the reader can open none. */
	resolveLink: (target: string) => string | null;
	/** The note's own path, for markdown links relative to its folder. */
	path?: string;
	missingLabel?: string;
	/** The words over a query or Bases block, whose results are not shown. */
	queryLabel: string;
	/** The note an embed names, or null when the reader can open none. */
	embed: (target: string) => Embedded | null;
}

/** The parser's side of the syntax: inline footnotes and math (highlights have their plugin). */
export function remarkObsidianSyntax(this: Processor) {
	const data = this.data();
	(data.micromarkExtensions ??= []).push(inlineFootnote(), obsidianMath());
	(data.fromMarkdownExtensions ??= []).push(
		inlineFootnoteFromMarkdown(),
		mathFromMarkdown(),
		// A line ending in an inline footnote stays in its text, as in a paragraph.
		{ canContainEols: ['inlineFootnote'] }
	);
}

/** An embedded note's box: the passes that run after embeds leave what is inside it alone. */
function isEmbedBox(node: Nodes): boolean {
	if (node.type !== 'noteElement') return false;
	const className = node.data.hProperties.className;
	return Array.isArray(className) && className.includes('note-embed');
}

/**
 * In front of every heading id, so that a heading never shares an id with a footnote (`fn-1`,
 * `footnote-label`) or an embedded note's elements. Block ids start with `^` and cannot clash.
 */
export const HEADING_ID_PREFIX = 'h-';

/** The anchor of a heading (its prefixed slug, as rehype-slug gives it) or of a block (`^id`). */
export function anchorOf(part: string): string {
	const last = part.split('#').at(-1)?.trim() ?? '';
	return last.startsWith('^') ? last : `${HEADING_ID_PREFIX}${slug(last)}`;
}

function decode(value: string): string {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}

/** `rel` from the folder of `base` (or from the top), or null when it climbs out of it. */
export function joinPath(base: string | undefined, rel: string): string | null {
	const parts = base ? base.split('/').slice(0, -1) : [];
	for (const segment of rel.split('/')) {
		if (segment === '' || segment === '.') continue;
		if (segment === '..') {
			if (parts.length === 0 || (parts.length === 1 && isMountSegment(parts[0]))) return null;
			parts.pop();
		} else {
			parts.push(segment);
		}
	}
	return parts.length > 0 ? parts.join('/') : null;
}

function missing(children: PhrasingContent[], label: string | undefined): PhrasingContent {
	return {
		type: 'emphasis',
		children,
		data: { hName: 'span', hProperties: { className: ['wikilink-missing'], title: label ?? '' } }
	};
}

function hasWords(nodes: PhrasingContent[]): boolean {
	return nodes.some((n) => (n.type === 'text' ? n.value.trim() !== '' : true));
}

/* Comments ---------------------------------------------------------------------------------- */

/** The file a transformer gets, as far as these plugins read it: the note's text. */
interface SourceFile {
	value: string | Uint8Array;
}

function sourceOf(file: SourceFile): string {
	return typeof file.value === 'string' ? file.value : new TextDecoder().decode(file.value);
}

/**
 * Nodes whose text is code, math or front matter: a `%%` inside them is text. Raw HTML is not
 * one of them: a comment inside a `<details>` block hides its words, which is the common case
 * and worth more than a `%%` in an attribute.
 */
const LITERAL = new Set(['yaml', 'code', 'inlineCode', 'math', 'inlineMath']);

/**
 * The note's text without its comments: `%%…%%` hides what stands between the two marks, in a
 * line or across blocks, as in Obsidian, and a `%%` left open hides the rest of the note. Marks
 * inside code and math do not count. Null when there is no comment.
 */
export function withoutComments(tree: Root, source: string): string | null {
	if (!source.includes('%%')) return null;
	const literal: [number, number][] = [];
	visit(tree, (node) => {
		const start = node.position?.start.offset;
		const end = node.position?.end.offset;
		if (LITERAL.has(node.type) && start !== undefined && end !== undefined) {
			literal.push([start, end]);
		}
	});
	// The marks come in order of position: the literal nodes are walked once, in step.
	literal.sort((a, b) => a[0] - b[0]);
	let next = 0;
	const marks: number[] = [];
	for (let at = source.indexOf('%%'); at !== -1; at = source.indexOf('%%', at)) {
		while (next < literal.length && literal[next][1] <= at) next++;
		if (next < literal.length && literal[next][0] <= at) {
			at = literal[next][1];
			continue;
		}
		marks.push(at);
		at += 2;
	}
	if (marks.length === 0) return null;
	let out = '';
	let last = 0;
	for (let i = 0; i < marks.length; i += 2) {
		out += source.slice(last, marks[i]);
		last = i + 1 < marks.length ? marks[i + 1] + 2 : source.length;
	}
	return out + source.slice(last);
}

/**
 * Hides comments before anything else reads the note: the text is parsed again without them,
 * so a comment that spans blocks (a list, a code block) takes them all away.
 */
export function remarkObsidianComments(this: Processor) {
	return (tree: Root, file: SourceFile) => {
		const stripped = withoutComments(tree, sourceOf(file));
		if (stripped === null) return;
		file.value = stripped;
		tree.children = (this.parse(stripped) as Root).children;
	};
}

/* Callouts ---------------------------------------------------------------------------------- */

export function titleCase(value: string): string {
	return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}

/**
 * `> [!type]± Title` becomes a callout: a `div`, or a `details` when it folds (`-` starts
 * closed, `+` open), with a title and the rest of the quote as its content.
 */
function callouts(tree: Root): void {
	visit(tree, 'blockquote', (node, index, parent) => {
		if (!parent || index === undefined) return;
		const first = node.children[0];
		if (first?.type !== 'paragraph') return;
		const head = first.children[0];
		if (head?.type !== 'text') return;
		const match = CALLOUT.exec(head.value);
		if (!match) return;
		head.value = head.value.slice(match[0].length);

		const title: PhrasingContent[] = [];
		const rest: PhrasingContent[] = [];
		let split = false;
		for (const child of first.children) {
			if (split) {
				rest.push(child);
			} else if (child.type === 'break') {
				split = true;
			} else if (child.type === 'text' && child.value.includes('\n')) {
				const at = child.value.indexOf('\n');
				title.push({ type: 'text', value: child.value.slice(0, at) });
				rest.push({ type: 'text', value: child.value.slice(at + 1) });
				split = true;
			} else {
				title.push(child);
			}
		}
		const lastTitle = title.at(-1);
		if (lastTitle?.type === 'text') lastTitle.value = lastTitle.value.trimEnd();

		const kind = calloutKind(match[1]);
		const fold = match[2];
		const body: RootContent[] = [
			...(hasWords(rest) ? [{ type: 'paragraph' as const, children: rest }] : []),
			...node.children.slice(1)
		];
		const children: RootContent[] = [
			noteElement(
				fold ? 'summary' : 'div',
				{ className: ['callout-title'] },
				hasWords(title) ? title : [{ type: 'text', value: titleCase(match[1]) }]
			)
		];
		if (body.length > 0) {
			children.push(noteElement('div', { className: ['callout-content'] }, body));
		}
		parent.children[index] = noteElement(
			fold ? 'details' : 'div',
			{ className: ['callout', `callout-${kind}`], ...(fold === '+' ? { open: true } : {}) },
			children
		);
		// Visit the callout in its new place, so a callout inside it is found too.
		return [SKIP, index];
	});
}

/* Tasks, footnotes, block identifiers, queries, highlights, math ---------------------------- */

/** `- [-]`, `- [~]` and any other mark show a checked box, as in Obsidian. */
function otherTasks(tree: Root): void {
	visit(tree, 'listItem', (node: ListItem) => {
		if (typeof node.checked === 'boolean') return;
		const first = node.children[0];
		if (first?.type !== 'paragraph') return;
		const head = first.children[0];
		if (head?.type !== 'text') return;
		const match = OTHER_TASK.exec(head.value);
		if (!match) return;
		node.checked = true;
		head.value = head.value.slice(match[0].length);
	});
}

/** `^[text]` becomes a footnote like `[^1]`, numbered where it stands. */
function inlineFootnotes(tree: Root): void {
	const definitions: FootnoteDefinition[] = [];
	visit(tree, 'inlineFootnote', (node, index, parent) => {
		if (!parent || index === undefined) return;
		const identifier = `inline-note-${definitions.length + 1}`;
		definitions.push({
			type: 'footnoteDefinition',
			identifier,
			label: identifier,
			children: [{ type: 'paragraph', children: node.children }]
		});
		parent.children[index] = { type: 'footnoteReference', identifier, label: identifier };
	});
	for (const definition of definitions) tree.children.push(definition);
}

interface BlockData {
	blockId?: string;
}

function setBlockId(node: Nodes, id: string): void {
	const data = (node.data ?? {}) as NonNullable<Nodes['data']> & BlockData;
	node.data = {
		...data,
		blockId: id,
		hProperties: { ...(data.hProperties ?? {}), id: `^${id}` }
	} as typeof data;
}

/**
 * `^id` at the end of a paragraph or list item is hidden and names that block; on a line of its
 * own after a block (a list, a quote, a table) it names that block.
 */
function blockIds(tree: Root): void {
	/** The paragraphs left empty, taken out of their parents once the walk is over. */
	const emptied = new Map<Parent, Set<Nodes>>();
	/** For each of them, the block before it that is not one of them. */
	const before = new Map<Nodes, Nodes | undefined>();
	visit(tree, 'paragraph', (node, index, parent) => {
		if (!parent || index === undefined) return;
		const last = node.children.at(-1);
		if (last?.type !== 'text') return;
		const match = BLOCK_ID.exec(last.value);
		if (!match) return;
		last.value = last.value.slice(0, match.index).trimEnd();
		if (!last.value) node.children.pop();
		if (!hasWords(node.children)) {
			const gone = emptied.get(parent) ?? new Set();
			emptied.set(parent, gone.add(node));
			const previous: Nodes | undefined = parent.children[index - 1];
			const owner = previous && before.has(previous) ? before.get(previous) : previous;
			before.set(node, owner);
			if (owner) setBlockId(owner, match[1]);
			return SKIP;
		}
		const owner = parent.type === 'listItem' && parent.children[0] === node ? parent : node;
		setBlockId(owner, match[1]);
	});
	for (const [parent, gone] of emptied) {
		parent.children = parent.children.filter((child) => !gone.has(child));
	}
}

/** ` ```query ` and ` ```base ` blocks: their text, under a line that says what is missing. */
function queryBlocks(tree: Root, label: string): void {
	visit(tree, 'code', (node, index, parent) => {
		if (!parent || index === undefined) return;
		const lang = node.lang?.toLowerCase();
		if (lang !== 'query' && lang !== 'base') return;
		parent.children[index] = noteElement('div', { className: ['query-block'] }, [
			noteElement('p', { className: ['query-block-label'] }, [{ type: 'text', value: label }]),
			node
		]);
		return [SKIP, index + 1];
	});
}

/** A character that no wikilink holds. */
const NOT_IN_WIKILINK = /[[\]\n]/;

/**
 * Formulas inside a wikilink go back to their source text, as in Obsidian, where a link's words
 * are never math: `[[#Energy $E=mc^2$]]` opens that heading. Math is read before the links, so
 * a formula with a `[[` before it and a `]]` after it, with no bracket or line end between, is
 * text again, joined to the text around it. One pass over the children.
 */
function mathInWikilinks(parent: Parent, source: string): void {
	const children = parent.children as PhrasingContent[];
	/** The source of each formula that goes back to text, by its place among the children. */
	const back = new Map<number, string>();
	let open = false;
	let pending: [number, string][] = [];
	for (const [index, child] of children.entries()) {
		if (child.type === 'inlineMath') {
			const start = child.position?.start.offset;
			const end = child.position?.end.offset;
			const text = start === undefined || end === undefined ? '' : source.slice(start, end);
			if (open && text && !NOT_IN_WIKILINK.test(text)) pending.push([index, text]);
			else [open, pending] = [false, []];
			continue;
		}
		if (child.type !== 'text') {
			[open, pending] = [false, []];
			continue;
		}
		const value = child.value;
		const stop = value.search(NOT_IN_WIKILINK);
		if (open && stop === -1) continue;
		if (open && value.startsWith(']]', stop)) for (const [i, text] of pending) back.set(i, text);
		const last = value.lastIndexOf('[[');
		open = last !== -1 && !NOT_IN_WIKILINK.test(value.slice(last + 2));
		pending = [];
	}
	if (back.size === 0) return;
	const out: PhrasingContent[] = [];
	for (const [index, child] of children.entries()) {
		const text = back.get(index);
		const node: PhrasingContent =
			text === undefined ? child : { type: 'text', value: text, position: child.position };
		const previous = out.at(-1);
		if (node.type === 'text' && previous?.type === 'text') {
			out[out.length - 1] = {
				type: 'text',
				value: previous.value + node.value,
				position:
					previous.position && node.position
						? { start: previous.position.start, end: node.position.end }
						: undefined
			};
		} else {
			out.push(node);
		}
	}
	parent.children = out;
}

function marksAndMath(tree: Root, source: string): void {
	visit(tree, (node) => {
		if ('children' in node && node.children.some((c) => c.type === 'inlineMath')) {
			mathInWikilinks(node, source);
		}
		if (node.type === 'highlight') {
			node.data = { ...node.data, hName: 'mark' };
		}
		// `$$…$$` inside a line is shown as a block of its own, as in Obsidian.
		const start = node.position?.start.offset;
		if (node.type === 'inlineMath' && start !== undefined && source.startsWith('$$', start)) {
			node.data = {
				...node.data,
				hProperties: { className: ['language-math', 'math-display'] }
			};
		}
	});
}

/* Links, embeds and tags -------------------------------------------------------------------- */

function wikilinkNodes(
	match: RegExpMatchArray,
	options: ObsidianOptions
): PhrasingContent[] | null {
	const [, bang, rawTarget, rawHeading, rawAlias] = match;
	const target = rawTarget.trim();
	const heading = rawHeading?.trim();
	const alias = rawAlias?.trim();
	const prefix: PhrasingContent[] = bang && FILE.test(target) ? [{ type: 'text', value: '!' }] : [];
	if (!target && !heading) return null;
	const parts = heading ? heading.split('#').map((p) => p.trim()) : [];
	const isBlock = parts.at(-1)?.startsWith('^') ?? false;
	const label =
		alias ||
		(!target
			? (parts.at(-1) ?? '')
			: heading && !isBlock
				? [target, ...parts].join(' › ')
				: target);
	let href: string | null;
	if (!target) {
		href = `#${anchorOf(heading ?? '')}`;
	} else {
		const note = options.resolveLink(target);
		href = note && heading ? `${note}#${ID_PREFIX}${anchorOf(heading)}` : note;
	}
	if (!href) return [...prefix, missing([{ type: 'text', value: label }], options.missingLabel)];
	return [
		...prefix,
		{
			type: 'link',
			url: href,
			children: [{ type: 'text', value: label }],
			data: { hProperties: { className: ['wikilink'] } }
		}
	];
}

function tagChip(tag: string): PhrasingContent {
	return {
		type: 'emphasis',
		children: [{ type: 'text', value: `#${tag}` }],
		data: { hName: 'span', hProperties: { className: ['note-tag'] } }
	};
}

/**
 * Runs `split` on every text node of the tree outside embedded notes (and, without `inLinks`,
 * outside the words of a link), and puts what it returns in the node's place. Each parent's
 * children are rebuilt in one pass, and the nodes `split` makes are not walked again.
 */
function splitTexts(
	tree: Root,
	split: (value: string) => PhrasingContent[] | null,
	inLinks = false
): void {
	const made = new Set<Nodes>();
	visit(tree, (node: Nodes) => {
		if (isEmbedBox(node) || made.has(node)) return SKIP;
		if (!('children' in node)) return;
		if (!inLinks && (node.type === 'link' || node.type === 'linkReference')) return;
		let changed = false;
		const children: Nodes[] = [];
		for (const child of node.children as Nodes[]) {
			const parts = child.type === 'text' ? split(child.value) : null;
			if (!parts) {
				children.push(child);
				continue;
			}
			changed = true;
			for (const part of parts) {
				if (part.type !== 'text') made.add(part);
				children.push(part);
			}
		}
		if (changed) node.children = children as never;
	});
}

/** Wikilinks and inline tags in the words of the note. */
function linksAndTags(tree: Root, options: ObsidianOptions): void {
	splitTexts(tree, (value) => {
		const found: { start: number; end: number; nodes: PhrasingContent[] }[] = [];
		for (const match of value.matchAll(NOTE_LINK)) {
			const nodes = wikilinkNodes(match, options);
			if (nodes) found.push({ start: match.index, end: match.index + match[0].length, nodes });
		}
		// Both lists come in order of position: the tags walk the links once, in step.
		const linked = found.length;
		let next = 0;
		for (const match of value.matchAll(INLINE_TAG)) {
			const end = match.index + match[0].length;
			const start = end - match[1].length - 1;
			while (next < linked && found[next].end <= start) next++;
			if (next < linked && found[next].start < end) continue;
			found.push({ start, end, nodes: [tagChip(match[1])] });
		}
		if (found.length === 0) return null;
		found.sort((a, b) => a.start - b.start);
		const parts: PhrasingContent[] = [];
		let last = 0;
		for (const f of found) {
			if (f.start > last) parts.push({ type: 'text', value: value.slice(last, f.start) });
			for (const node of f.nodes) parts.push(node);
			last = f.end;
		}
		if (last < value.length) parts.push({ type: 'text', value: value.slice(last) });
		return parts;
	});
}

/**
 * A line ending inside a paragraph is a line break, as in Obsidian with "strict line breaks"
 * off (what remark-breaks does, without its `splice(…, ...nodes)`, which overflows the call
 * stack on a paragraph of many short lines).
 */
export function remarkLineBreaks() {
	return (tree: Root) =>
		splitTexts(
			tree,
			(value) => {
				if (!value.includes('\n') && !value.includes('\r')) return null;
				const parts: PhrasingContent[] = [];
				let last = 0;
				for (const match of value.matchAll(/\r?\n|\r/g)) {
					if (match.index > last)
						parts.push({ type: 'text', value: value.slice(last, match.index) });
					parts.push({ type: 'break' });
					last = match.index + match[0].length;
				}
				if (last < value.length) parts.push({ type: 'text', value: value.slice(last) });
				return parts;
			},
			true
		);
}

/**
 * What a markdown link names: null when it is no link to a note (a scheme, `/`, `?`, or one of
 * ours); otherwise its fragment, and its path as written (decoded), or '' when it only jumps
 * within the note.
 */
function noteLinkPath(node: Link): { fragment: string; path: string } | null {
	const url = node.url;
	if (node.data?.hProperties?.className || !url) return null;
	if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('/') || url.startsWith('?')) return null;
	const hash = url.indexOf('#');
	const fragment = hash === -1 ? '' : decode(url.slice(hash + 1));
	return { fragment, path: decode(hash === -1 ? url : url.slice(0, hash)) };
}

/** The paths a markdown link's `path` may point to, in order: from the note's folder, then from the top. */
function candidatesOf(notePath: string | undefined, path: string): (string | null)[] {
	return [...new Set([joinPath(notePath, path), joinPath(undefined, path)])];
}

/**
 * What a markdown link names: null when it is no link to a note; otherwise its fragment, and
 * the paths it may point to in order, or no paths when it only jumps within the note.
 */
function noteLinkTarget(
	node: Link,
	notePath: string | undefined
): { fragment: string; candidates: (string | null)[] | null } | null {
	const link = noteLinkPath(node);
	if (!link) return null;
	const { fragment, path } = link;
	return { fragment, candidates: path ? candidatesOf(notePath, path) : null };
}

/**
 * A markdown link without a scheme names a note, as in Obsidian: from the note's folder first
 * (`../Other.md`), then from the top of the notebook or by its name. `#Heading` jumps to a
 * heading of this note.
 */
function markdownLinks(tree: Root, options: ObsidianOptions): void {
	visit(tree, (any: Nodes, index, parent) => {
		if (isEmbedBox(any)) return SKIP;
		if (any.type !== 'link' || !parent || index === undefined) return;
		const node: Link = any;
		const target = noteLinkTarget(node, options.path);
		if (!target) return;
		const { fragment, candidates } = target;
		if (!candidates) {
			if (fragment) node.url = `#${anchorOf(fragment)}`;
			return;
		}
		let href: string | null = null;
		for (const candidate of candidates) {
			if (candidate) href = options.resolveLink(candidate);
			if (href) break;
		}
		if (href) {
			node.url = fragment ? `${href}#${ID_PREFIX}${anchorOf(fragment)}` : href;
			return;
		}
		parent.children[index] = missing(node.children, options.missingLabel);
		return SKIP;
	});
}

/** The part of an embedded note that `#Heading` or `#^id` names, or all of it. */
function section(tree: Root, heading: string | undefined): RootContent[] | null {
	const notes = tree.children.filter(
		(n) => n.type === 'definition' || n.type === 'footnoteDefinition'
	);
	if (!heading) return tree.children;
	const part = heading.split('#').at(-1)?.trim() ?? '';
	if (part.startsWith('^')) {
		const id = part.slice(1);
		let found = null as RootContent | null;
		visit(tree, (node, _index, parent) => {
			if ((node.data as BlockData | undefined)?.blockId !== id || node.type === 'root') return;
			found =
				node.type === 'listItem' && parent?.type === 'list'
					? { ...parent, children: [node] }
					: node;
			return false;
		});
		return found ? [found, ...notes] : null;
	}
	// The words first, in lower case with the white space collapsed; the slug only when no
	// heading has those words, so a heading with math or marks is found as its links find it.
	const words = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');
	const wanted = words(part);
	const headingIndex = (match: (n: Nodes) => boolean) =>
		tree.children.findIndex((n) => n.type === 'heading' && match(n));
	let start = headingIndex((n) => words(toString(n)) === wanted);
	if (start === -1) {
		const wantedId = anchorOf(part);
		start = headingIndex((n) => `${HEADING_ID_PREFIX}${slug(toString(n).trim())}` === wantedId);
	}
	if (start === -1) return null;
	const depth = (tree.children[start] as { depth: number }).depth;
	let end = start + 1;
	while (end < tree.children.length) {
		const n = tree.children[end];
		if (n.type === 'heading' && n.depth <= depth) break;
		end++;
	}
	const shown = tree.children.slice(start, end);
	const inShown = new Set(shown);
	return [...shown, ...notes.filter((n) => !inShown.has(n))];
}

/**
 * `![[Note]]`, `![[Note#Heading]]` and `![[Note#^id]]` standing in a paragraph show the note,
 * or its part, in a box with a link to it. The paragraph splits around the box.
 */
function embeds(tree: Root, options: ObsidianOptions): void {
	visit(tree, 'paragraph', (node, index, parent) => {
		if (!parent || index === undefined) return;
		if (!node.children.some((c) => c.type === 'text' && c.value.includes('![['))) return;
		const out: RootContent[] = [];
		let run: PhrasingContent[] = [];
		let changed = false;
		const flush = () => {
			const first = run[0];
			// `trimEnd`, not `/\s+$/`, which tries every space of a long run from each of them.
			if (first?.type === 'text') first.value = first.value.trimStart();
			const last = run.at(-1);
			if (last?.type === 'text') last.value = last.value.trimEnd();
			if (hasWords(run)) out.push({ type: 'paragraph', children: run });
			run = [];
		};
		for (const child of node.children) {
			if (child.type !== 'text') {
				run.push(child);
				continue;
			}
			let last = 0;
			for (const match of child.value.matchAll(EMBED)) {
				const target = match[1].trim();
				if (!target || FILE.test(target)) continue;
				const note = options.embed(target);
				const shown = note?.tree ? section(note.tree, match[2]) : null;
				if (!note || !shown) continue;
				const before = child.value.slice(last, match.index);
				if (before) run.push({ type: 'text', value: before });
				flush();
				const label = match[3]?.trim() || (match[2] ? `${target} › ${match[2].trim()}` : target);
				out.push(
					noteElement('div', { className: ['note-embed'] }, [
						noteElement('p', { className: ['note-embed-title'] }, [
							{
								type: 'link',
								url: note.href,
								children: [{ type: 'text', value: label }],
								data: { hProperties: { className: ['wikilink'] } }
							}
						]),
						...shown
					])
				);
				last = match.index + match[0].length;
				changed = true;
			}
			if (last < child.value.length) run.push({ type: 'text', value: child.value.slice(last) });
		}
		if (!changed) return;
		flush();
		replaceChild(parent, index, out);
		return [SKIP, index + out.length];
	});
}

/**
 * Gives an embedded note's names of their own, apart from the host's: its footnotes, its link
 * reference definitions and the references to them (remark-rehype gathers definitions over the
 * whole page, so a shared name would let one note change the other's links), and the ids of its
 * elements. Block ids get the prefix. Headings get an id of their own, `<prefix>h-1` and so on:
 * rehype-slug leaves a heading that has an id alone, so the embedded headings stay out of the
 * host's slug numbering, and `[[#Heading]]` in the host opens the host's heading.
 */
export function scopeEmbedded(tree: Root, prefix: string): void {
	let headings = 0;
	visit(tree, (node) => {
		if (node.type === 'footnoteReference' || node.type === 'footnoteDefinition') {
			node.identifier = `${prefix}${node.identifier}`;
			node.label = `${prefix}${node.label ?? node.identifier}`;
		} else if (
			node.type === 'definition' ||
			node.type === 'linkReference' ||
			node.type === 'imageReference'
		) {
			// The label stays: a reference without a definition shows it as text.
			node.identifier = `${prefix}${node.identifier}`;
		}
		const properties = node.data?.hProperties;
		if (typeof properties?.id === 'string') {
			properties.id = `${prefix}${properties.id}`;
		} else if (node.type === 'heading') {
			node.data = { ...node.data, hProperties: { ...properties, id: `${prefix}h-${++headings}` } };
		}
	});
}

/**
 * The note's own syntax, turned to what the reader shows: everything that needs no other note.
 * Runs after `remarkNoteSyntax`, and before `remarkObsidianLinks`.
 */
export function remarkObsidianBlocks(options: Pick<ObsidianOptions, 'queryLabel'>) {
	return (tree: Root, file: SourceFile) => {
		allowHtml(tree);
		callouts(tree);
		otherTasks(tree);
		inlineFootnotes(tree);
		blockIds(tree);
		queryBlocks(tree, options.queryLabel);
		marksAndMath(tree, sourceOf(file));
	};
}

/** Embeds, links and tags: the part that asks where links go. Runs after `remarkObsidianBlocks`. */
export function remarkObsidianLinks(options: ObsidianOptions) {
	return (tree: Root) => {
		embeds(tree, options);
		markdownLinks(tree, options);
		linksAndTags(tree, options);
	};
}

/**
 * The link and embed targets of a note, apart from where it stands: the wikilink and embed
 * targets, and the paths of its markdown links to notes as written (decoded). `targetsAt` gives
 * the targets the render asks for from a place, so these can be stored with the note and serve
 * every reader, whatever path the note has for them.
 */
export interface TargetParts {
	wikilinks: string[];
	embeds: string[];
	paths: string[];
	/**
	 * The targets of the leading `# heading` that a page leaves out when it shows that text as
	 * its title (`heading`), apart from the rest: `targetsAt` counts them for a page with another
	 * title, and for the embeds of the note, which show the heading. Left out when it has none.
	 */
	lead?: Omit<TargetParts, 'lead'> & { heading: string };
}

/**
 * The link and embed targets that `remarkObsidianLinks` asks for on this tree when no target
 * resolves, in the order it asks, without changing the tree. A link or embed that resolves only
 * hides text from the later steps, so these are all the targets the render can ask for.
 */
export function linkTargets(
	tree: Root,
	notePath: string | undefined
): { links: string[]; embeds: string[] } {
	return targetsAt(linkTargetParts(tree), notePath);
}

/**
 * The targets the render of a note at `notePath` asks for, from its `parts`, in the order it
 * asks. `title` is the page's title, which leaves out the leading heading that holds it.
 */
export function targetsAt(
	parts: TargetParts,
	notePath: string | undefined,
	title?: string
): { links: string[]; embeds: string[] } {
	const lead = parts.lead && parts.lead.heading !== title ? parts.lead : null;
	const links = new Set<string>();
	for (const path of [...(lead?.paths ?? []), ...parts.paths]) {
		for (const candidate of candidatesOf(notePath, path)) if (candidate) links.add(candidate);
	}
	for (const target of [...(lead?.wikilinks ?? []), ...parts.wikilinks]) links.add(target);
	return { links: [...links], embeds: [...new Set([...(lead?.embeds ?? []), ...parts.embeds])] };
}

/** `linkTargets` of a tree, apart from where its note stands (`TargetParts`). */
export function linkTargetParts(tree: Root): TargetParts {
	const wikilinks = new Set<string>();
	const paths = new Set<string>();
	const embedded = new Set<string>();
	// As `embeds`.
	visit(tree, 'paragraph', (node) => {
		if (!node.children.some((c) => c.type === 'text' && c.value.includes('![['))) return;
		for (const child of node.children) {
			if (child.type !== 'text') continue;
			for (const match of child.value.matchAll(EMBED)) {
				const target = match[1].trim();
				if (target && !FILE.test(target)) embedded.add(target);
			}
		}
	});
	// As `markdownLinks`: a link to a note that does not resolve becomes a missing link.
	const missingLinks = new Set<Nodes>();
	visit(tree, (node: Nodes, index, parent) => {
		if (isEmbedBox(node)) return SKIP;
		if (node.type !== 'link' || !parent || index === undefined) return;
		const path = noteLinkPath(node)?.path;
		if (!path) return;
		paths.add(path);
		missingLinks.add(node);
		return SKIP;
	});
	// As `linksAndTags`, whose words of a missing link are words of the note again.
	visit(tree, (node: Nodes) => {
		if (isEmbedBox(node)) return SKIP;
		if (!('children' in node)) return;
		if ((node.type === 'link' && !missingLinks.has(node)) || node.type === 'linkReference') return;
		for (const child of node.children as Nodes[]) {
			if (child.type !== 'text') continue;
			for (const match of child.value.matchAll(NOTE_LINK)) {
				const target = match[2].trim();
				if (target) wikilinks.add(target);
			}
		}
	});
	return { wikilinks: [...wikilinks], embeds: [...embedded], paths: [...paths] };
}
