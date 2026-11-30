import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import { toString } from 'mdast-util-to-string';
import { visit } from 'unist-util-visit';
import { parse as parseYaml } from 'yaml';
import type { Root } from 'mdast';

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
export const WIKILINK = /\[\[([^\]|#\n]+)(?:#([^\]|\n]*))?(?:\|([^\]\n]*))?\]\]/g;
const INLINE_TAG = /(?:^|[\s(])#([\p{L}_][\p{L}\p{N}_\-/]*)/gu;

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

export function splitFrontmatter(content: string): NoteParts {
	const match = FRONTMATTER.exec(content);
	if (!match) return { frontmatter: {}, frontmatterBlock: '', body: content };
	let data: unknown;
	try {
		data = parseYaml(match[1]);
	} catch {
		data = {};
	}
	const frontmatter =
		data && typeof data === 'object' && !Array.isArray(data)
			? (data as Record<string, unknown>)
			: {};
	return { frontmatter, frontmatterBlock: match[0], body: content.slice(match[0].length) };
}

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkFrontmatter, ['yaml']);

function parseTree(content: string): Root {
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

export function analyzeNote(content: string, path = ''): NoteAnalysis {
	const { frontmatter } = splitFrontmatter(content);
	const tree = parseTree(content);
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

	const lineCount = content.split('\n').length;
	headings.forEach((h, i) => {
		const next = headings.slice(i + 1).find((o) => o.depth <= h.depth);
		h.endLine = next ? next.line - 1 : lineCount;
	});

	const fmTitle = typeof frontmatter.title === 'string' ? frontmatter.title : undefined;
	const h1 = headings.find((h) => h.depth === 1)?.text;
	return {
		frontmatter,
		tags: [...tags],
		links,
		headings,
		title: fmTitle ?? h1 ?? noteNameFromPath(path)
	};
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

/** What a wikilink target is matched by: the path without `.md`, in lower case. */
export function linkKey(target: string): string {
	return target.trim().replace(/\.md$/i, '').toLowerCase();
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

/** Finds a heading by its text (case-insensitive). Throws on no or several matches. */
export function findSection(content: string, heading: string): Heading {
	const wanted = heading
		.replace(/^#+\s*/, '')
		.trim()
		.toLowerCase();
	const matches = analyzeNote(content).headings.filter((h) => h.text.toLowerCase() === wanted);
	if (matches.length === 0) throw new SectionError(`No section titled "${heading}"`);
	if (matches.length > 1) throw new SectionError(`Several sections are titled "${heading}"`);
	return matches[0];
}

export class SectionError extends Error {}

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
