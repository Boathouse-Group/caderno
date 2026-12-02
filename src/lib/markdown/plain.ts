import type { Nodes, Root } from 'mdast';
import {
	analyzeNote,
	parseTree,
	splitFrontmatterBlock,
	WIKILINK,
	type NoteAnalysis
} from './extract.ts';

/** Nodes that end a run of words: their text never runs into the next block's. */
const BLOCKS = new Set([
	'paragraph',
	'heading',
	'code',
	'blockquote',
	'listItem',
	'tableRow',
	'footnoteDefinition'
]);

/** Characters the search uses to mark matches; never left in the text it marks. */
export const MATCH_START = '\u0001';
export const MATCH_END = '\u0002';

function collect(node: Nodes, out: string[]): void {
	switch (node.type) {
		// Front matter, raw HTML and link definitions are not what a person reads.
		case 'yaml':
		case 'html':
		case 'definition':
			return;
		case 'text':
			out.push(
				node.value.replace(WIKILINK, (_all, target: string, _heading, alias?: string) =>
					(alias?.trim() || target).trim()
				)
			);
			return;
		case 'inlineCode':
		case 'code':
			out.push(node.value);
			break;
		case 'image':
		case 'imageReference':
			out.push(node.alt ?? '');
			return;
		case 'break':
		case 'thematicBreak':
			out.push(' ');
			return;
	}
	if ('children' in node) for (const child of node.children) collect(child, out);
	if (BLOCKS.has(node.type)) out.push('\n');
	// The cells of a row read as words of one line.
	else if (node.type === 'tableCell') out.push(' ');
}

/**
 * A note as plain text, the way a person reads it: no front matter, no markdown symbols
 * (heading marks, emphasis, list and task markers, code fences, table pipes), links and
 * wikilinks as their text, images as their alt text. Blocks are separated by a newline.
 */
export function plainText(markdown: string): string {
	return plainTextOf(parseTree(markdown));
}

function plainTextOf(tree: Root): string {
	const out: string[] = [];
	collect(tree, out);
	return out
		.join('')
		.replaceAll(MATCH_START, '')
		.replaceAll(MATCH_END, '')
		.replace(/[ \t]+/g, ' ')
		.replace(/ *\n[\s]*/g, '\n')
		.trim();
}

/** `analyzeNote` and `plainText` of a note from one parse, as a write stores them. */
export function analyzeWithPlainText(
	content: string,
	path = ''
): NoteAnalysis & { plainText: string } {
	const tree = parseTree(content);
	return { ...analyzeNote(content, path, tree), plainText: plainTextOf(tree) };
}

/**
 * The text of a search excerpt for a note whose plain text is not stored yet, without a parse:
 * its markdown after the front matter. Its `*` stay, as those of a stored plain text do:
 * `excerptLine` escapes them.
 */
export function unparsedExcerptText(markdown: string): string {
	return splitFrontmatterBlock(markdown)
		.body.replaceAll(MATCH_START, '')
		.replaceAll(MATCH_END, '')
		.trim();
}

/** One piece of a search excerpt: plain text, marked when it matched the search. */
export interface ExcerptPart {
	text: string;
	match: boolean;
}

/** Splits an excerpt marked with `MATCH_START` and `MATCH_END` into parts, on one line. */
export function excerptParts(marked: string): ExcerptPart[] {
	const parts: ExcerptPart[] = [];
	const flat = marked.replace(/\s+/g, ' ').trim();
	for (const [i, piece] of flat.split(new RegExp(`[${MATCH_START}${MATCH_END}]`)).entries()) {
		if (piece) parts.push({ text: piece, match: i % 2 === 1 });
	}
	return parts;
}

/**
 * An excerpt as one line of text, matches wrapped in `**`, for an assistant. Every `*` and `\`
 * in the text, inside a match or outside, is escaped (`\*`, `\\`), so `**` only ever marks a
 * match, and a part that ends in `\` cannot escape the first `*` of the marker after it.
 */
export function excerptLine(parts: ExcerptPart[]): string {
	const esc = (text: string) => text.replace(/[*\\]/g, '\\$&');
	return parts.map((p) => (p.match ? `**${esc(p.text)}**` : esc(p.text))).join('');
}
