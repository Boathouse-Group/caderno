import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import { toString } from 'mdast-util-to-string';
import { visit } from 'unist-util-visit';
import { parse as parseYaml } from 'yaml';
import type { Root } from 'mdast';
import { remarkLinearInline } from './linear-inline.ts';

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
/**
 * `[[target#heading|alias]]`. No part holds `[`, as in Obsidian, so a `[[` left open stops at
 * the next `[` instead of running to the end of the line from each `[[`.
 */
export const WIKILINK = /\[\[([^[\]|#\n]+)(?:#([^[\]|\n]*))?(?:\|([^[\]\n]*))?\]\]/g;
export const INLINE_TAG = /(?:^|[\s(])#([\p{L}_][\p{L}\p{N}_\-/]*)/gu;

export interface Heading {
	depth: number;
	text: string;
	/** 1-based line of the heading. */
	line: number;
	/** 1-based last line of the section (inclusive). */
	endLine: number;
}

export interface Wikilink {
	target: string;
	heading?: string;
	alias?: string;
}

export interface NoteParts {
	frontmatter: Record<string, unknown>;
	/** Raw front matter block including the fences, or '' when absent. */
	frontmatterBlock: string;
	body: string;
}

/**
 * The front matter block (fences included, or '') and the body after it, without reading the
 * YAML: some YAML takes seconds to parse, so the server parses it only in a worker thread.
 */
export function splitFrontmatterBlock(content: string): Omit<NoteParts, 'frontmatter'> {
	const match = FRONTMATTER.exec(content);
	if (!match) return { frontmatterBlock: '', body: content };
	return { frontmatterBlock: match[0], body: content.slice(match[0].length) };
}

export function splitFrontmatter(content: string): NoteParts {
	const match = FRONTMATTER.exec(content);
	if (!match) return { frontmatter: {}, frontmatterBlock: '', body: content };
	let data: unknown;
	try {
		data = parseYaml(match[1]);
		// The page metadata stores the front matter again as text: a value much larger than its
		// text reads as none.
		if ((JSON.stringify(data) ?? '').length > 2 * match[1].length + 1024) data = {};
	} catch {
		data = {};
	}
	const frontmatter =
		data && typeof data === 'object' && !Array.isArray(data)
			? (data as Record<string, unknown>)
			: {};
	return { frontmatter, frontmatterBlock: match[0], body: content.slice(match[0].length) };
}

const parser = unified()
	.use(remarkParse)
	.use(remarkGfm)
	.use(remarkFrontmatter, ['yaml'])
	.use(remarkLinearInline);

/** The tree `analyzeNote` reads, for another reader of the same parse (`analyzeWithPlainText`). */
export function parseTree(content: string): Root {
	return parser.parse(content);
}

export interface NoteAnalysis {
	frontmatter: Record<string, unknown>;
	tags: string[];
	links: Wikilink[];
	headings: Heading[];
	title: string;
}

function frontmatterTags(frontmatter: Record<string, unknown>): string[] {
	const raw = frontmatter.tags ?? frontmatter.tag;
	const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,\s]+/) : [];
	return list
		.filter((t): t is string => typeof t === 'string')
		.map((t) => t.trim().replace(/^#/, ''))
		.filter(Boolean);
}

export function analyzeNote(content: string, path = '', tree = parseTree(content)): NoteAnalysis {
	const { frontmatter } = splitFrontmatter(content);
	const tags = new Set(frontmatterTags(frontmatter));
	const links: Wikilink[] = [];
	const headings: Heading[] = [];

	visit(tree, (node) => {
		if (node.type === 'text') {
			for (const m of node.value.matchAll(WIKILINK)) {
				links.push({
					target: m[1].trim(),
					heading: m[2]?.trim() || undefined,
					alias: m[3]?.trim() || undefined
				});
			}
			for (const m of node.value.matchAll(INLINE_TAG)) tags.add(m[1]);
		}
		if (node.type === 'heading' && node.position) {
			headings.push({
				depth: node.depth,
				text: toString(node).trim(),
				line: node.position.start.line,
				endLine: 0
			});
		}
	});

	// A section ends before the next heading of its depth or less: one pass with the headings
	// still open, so a note of many headings takes linear time.
	const open: Heading[] = [];
	for (const h of headings) {
		while (open.length && open[open.length - 1].depth >= h.depth) {
			(open.pop() as Heading).endLine = h.line - 1;
		}
		open.push(h);
	}
	const lineCount = content.split('\n').length;
	for (const h of open) h.endLine = lineCount;

	return {
		frontmatter,
		tags: [...tags],
		links,
		headings,
		title: textTitle(frontmatter, headings) ?? noteNameFromPath(path)
	};
}

/**
 * The title a note's text gives: its front matter `title`, else its first `# heading`; null
 * when it has neither, and the note's title is then its file name.
 */
export function textTitle(
	frontmatter: Record<string, unknown>,
	headings: Heading[]
): string | null {
	if (typeof frontmatter.title === 'string') return frontmatter.title;
	return headings.find((h) => h.depth === 1)?.text ?? null;
}

/** Above this, a note's description is cut: it travels with every search hit. */
export const MAX_DESCRIPTION_CHARS = 300;

/**
 * The note's `description` from its front matter, on one line and cut at `max` characters,
 * or null when it has none. Only a text value counts.
 */
export function noteDescription(
	frontmatter: Record<string, unknown>,
	max = MAX_DESCRIPTION_CHARS
): string | null {
	const raw = frontmatter.description;
	if (typeof raw !== 'string') return null;
	const line = raw.replace(/\s+/g, ' ').trim();
	if (!line) return null;
	const chars = [...line];
	return chars.length > max
		? `${chars
				.slice(0, max - 1)
				.join('')
				.trimEnd()}…`
		: line;
}

export function noteNameFromPath(path: string): string {
	const file = path.split('/').pop() ?? path;
	return file.replace(/\.md$/i, '');
}

/** What a wikilink target is matched by: the path without `.md`, in NFC and lower case. */
export function linkKey(target: string): string {
	return target.normalize('NFC').trim().replace(/\.md$/i, '').toLowerCase();
}

/**
 * Picks the note a wikilink target points to among `paths`: the exact path (without `.md`,
 * ignoring case) first, then, for a target without `/`, the note name. When several notes have
 * that name, the first of `paths` wins.
 */
export function linkResolver(paths: string[]): (target: string) => string | null {
	const byPath = new Map<string, string>();
	const byName = new Map<string, string>();
	for (const path of paths) {
		const key = linkKey(path);
		if (!byPath.has(key)) byPath.set(key, path);
		const name = key.split('/').pop() ?? key;
		if (!byName.has(name)) byName.set(name, path);
	}
	return (target) => {
		const key = linkKey(target);
		return byPath.get(key) ?? (key.includes('/') ? null : (byName.get(key) ?? null));
	};
}

/**
 * `text` without its trailing newlines. By hand: the pattern /\n+$/ tries every newline of a
 * long run from each of them, which takes seconds on a note of 250 KB.
 */
export function trimNewlinesEnd(text: string): string {
	let end = text.length;
	while (end > 0 && text[end - 1] === '\n') end--;
	return text.slice(0, end);
}

export function sliceLines(content: string, from: number, to: number): string {
	return content
		.split('\n')
		.slice(from - 1, to)
		.join('\n');
}

/** Replaces lines `from..to` (1-based, inclusive) with `replacement`. */
export function spliceLines(
	content: string,
	from: number,
	to: number,
	replacement: string
): string {
	const lines = content.split('\n');
	lines.splice(from - 1, to - from + 1, ...replacement.split('\n'));
	return lines.join('\n');
}
