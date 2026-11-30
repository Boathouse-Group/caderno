import type {
	FootnoteDefinition,
	Link,
	ListItem,
	Nodes,
	PhrasingContent,
	Root,
	RootContent
} from 'mdast';
import type { Processor } from 'unified';
import { SKIP, visit } from 'unist-util-visit';
import { toString } from 'mdast-util-to-string';
import { slug } from 'github-slugger';
import type {} from 'remark-highlight-mark';
import { inlineFootnote } from 'micromark-extension-inline-footnote';
import { inlineFootnoteFromMarkdown } from 'mdast-util-inline-footnote';
import { mathFromMarkdown } from 'mdast-util-math';
import { INLINE_TAG } from './extract.ts';
import { allowHtml } from './html-allowlist.ts';
import { obsidianMath } from './math-text.ts';
import { noteElement } from './note-node.ts';

/**
 * Obsidian's syntax in the reader (decision 0131): highlights, inline footnotes, math and
 * comments, callouts, tasks with any mark, block identifiers, heading and block links, links
 * to notes as markdown links, note embeds, inline tags and the query and Bases blocks. Only
 * the display: what counts as a tag or a link for the notebook is `extract.ts`.
 */

/** The id every element of a note gets in front of its own, from the sanitiser's clobber rule. */
export const ID_PREFIX = 'user-content-';

/** A wikilink as the reader shows it: `[[target#heading|alias]]`, `![[…]]` for an embed. */
const WIKILINK = /(!?)\[\[([^\]|#\n]*)(?:#([^\]|\n]*))?(?:\|([^\]\n]*))?\]\]/g;
const EMBED = /!\[\[([^\]|#\n]*)(?:#([^\]|\n]*))?(?:\|([^\]\n]*))?\]\]/g;
/** A file other than a note (`image.png`): its embed is out of scope and stays as it was. */
const FILE = /\.(?!md$)[A-Za-z0-9]{1,5}$/i;
const CALLOUT = /^\[!([\w-]+)\]([+-]?)[ \t]*/;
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
	(data.fromMarkdownExtensions ??= []).push(inlineFootnoteFromMarkdown(), mathFromMarkdown());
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
			if (parts.length === 0 || (parts.length === 1 && parts[0].startsWith('@'))) return null;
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
	const marks: number[] = [];
	for (let at = source.indexOf('%%'); at !== -1; at = source.indexOf('%%', at)) {
		const inside = literal.find(([start, end]) => at >= start && at < end);
		if (inside) {
			at = inside[1];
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

function titleCase(value: string): string {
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

		const kind = CALLOUT_TYPES[match[1].toLowerCase()] ?? 'note';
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
	tree.children.push(...definitions);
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
	visit(tree, 'paragraph', (node, index, parent) => {
		if (!parent || index === undefined) return;
		const last = node.children.at(-1);
		if (last?.type !== 'text') return;
		const match = BLOCK_ID.exec(last.value);
		if (!match) return;
		last.value = last.value.slice(0, match.index).trimEnd();
		if (!last.value) node.children.pop();
		if (!hasWords(node.children)) {
			const previous = parent.children[index - 1];
			parent.children.splice(index, 1);
			if (previous) setBlockId(previous, match[1]);
			return [SKIP, index];
		}
		const owner = parent.type === 'listItem' && parent.children[0] === node ? parent : node;
		setBlockId(owner, match[1]);
	});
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

function marksAndMath(tree: Root, source: string): void {
	visit(tree, (node) => {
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

/** Wikilinks and inline tags in the words of the note. */
function linksAndTags(tree: Root, options: ObsidianOptions): void {
	visit(tree, (node: Nodes, index, parent) => {
		if (isEmbedBox(node)) return SKIP;
		if (node.type !== 'text' || !parent || index === undefined) return;
		if (parent.type === 'link' || parent.type === 'linkReference') return;
		const value = node.value;
		const found: { start: number; end: number; nodes: PhrasingContent[] }[] = [];
		for (const match of value.matchAll(WIKILINK)) {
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
		if (found.length === 0) return;
		found.sort((a, b) => a.start - b.start);
		const parts: PhrasingContent[] = [];
		let last = 0;
		for (const f of found) {
			if (f.start > last) parts.push({ type: 'text', value: value.slice(last, f.start) });
			parts.push(...f.nodes);
			last = f.end;
		}
		if (last < value.length) parts.push({ type: 'text', value: value.slice(last) });
		// Not `splice(index, 1, ...parts)`: tens of thousands of parts overflow the call stack.
		const after = parent.children.splice(index + 1);
		parent.children[index] = parts[0];
		for (const part of parts.slice(1)) parent.children.push(part as never);
		for (const child of after) parent.children.push(child as never);
		return [SKIP, index + parts.length];
	});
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
		const url = node.url;
		if (node.data?.hProperties?.className || !url) return;
		if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('/') || url.startsWith('?')) return;
		const hash = url.indexOf('#');
		const fragment = hash === -1 ? '' : decode(url.slice(hash + 1));
		const path = decode(hash === -1 ? url : url.slice(0, hash));
		if (!path) {
			if (fragment) node.url = `#${anchorOf(fragment)}`;
			return;
		}
		const candidates = [...new Set([joinPath(options.path, path), joinPath(undefined, path)])];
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
	const wanted = part.toLowerCase().replace(/\s+/g, ' ');
	const start = tree.children.findIndex(
		(n) => n.type === 'heading' && toString(n).trim().toLowerCase().replace(/\s+/g, ' ') === wanted
	);
	if (start === -1) return null;
	const depth = (tree.children[start] as { depth: number }).depth;
	let end = start + 1;
	while (end < tree.children.length) {
		const n = tree.children[end];
		if (n.type === 'heading' && n.depth <= depth) break;
		end++;
	}
	const shown = tree.children.slice(start, end);
	return [...shown, ...notes.filter((n) => !shown.includes(n))];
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
			if (first?.type === 'text') first.value = first.value.replace(/^\s+/, '');
			const last = run.at(-1);
			if (last?.type === 'text') last.value = last.value.replace(/\s+$/, '');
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
		parent.children.splice(index, 1, ...out);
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

/** The note's tree, turned to what the reader shows. Runs after `remarkNoteSyntax`. */
export function remarkObsidian(options: ObsidianOptions) {
	return (tree: Root, file: SourceFile) => {
		allowHtml(tree);
		callouts(tree);
		otherTasks(tree);
		inlineFootnotes(tree);
		blockIds(tree);
		queryBlocks(tree, options.queryLabel);
		marksAndMath(tree, sourceOf(file));
		embeds(tree, options);
		markdownLinks(tree, options);
		linksAndTags(tree, options);
	};
}
