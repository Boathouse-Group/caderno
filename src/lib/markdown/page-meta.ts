import { noteDescription, noteNameFromPath, textTitle, type NoteAnalysis } from './extract.ts';
import type { TargetParts } from './obsidian.ts';

/**
 * The version of the stored shape and of the parse that makes it. Raise it whenever either
 * changes: a stored value of another version counts as missing, and the background fill
 * stores it again.
 */
export const PAGE_META_VERSION = 1;

/**
 * What the note page shows beside a note's text, stored by the parse of each write with the
 * rest of the note's metadata (decision 0146), so a page view parses nothing to show it.
 */
export interface PageMeta {
	/** `PAGE_META_VERSION` when it was stored. */
	version: number;
	/** The front matter `title` or the first `# heading`; null for neither (`pageTitle`). */
	title: string | null;
	/** The front matter `description` on one line, not cut; null for none. */
	description: string | null;
	/** The front matter in its order, as text, without the tags, the title and the description. */
	properties: { key: string; value: string }[];
	/** The link and embed targets the render asks for; null when the parse left them out. */
	targets: TargetParts | null;
	/**
	 * The SHA-256 of the text it was parsed from: a reader uses it only for that text, so a
	 * write that did not store it (an earlier release) makes it no longer count.
	 */
	text: string;
}

/**
 * A parse of a note, with its link and embed targets and its plain text when the job asked for
 * them.
 */
export type NoteParse = NoteAnalysis & { targets?: TargetParts; plainText?: string };

/** A front matter value as short text, for the properties list. */
function propertyText(value: unknown): string {
	if (value === null || value === undefined) return '';
	if (Array.isArray(value)) return value.map(propertyText).join(', ');
	if (value instanceof Date) return value.toISOString().slice(0, 10);
	if (typeof value === 'string') return value;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	return JSON.stringify(value) ?? '';
}

/** What the note page shows from a parse of the note; the caller adds the version and the hash. */
export function pageMetaOf(parse: NoteParse): Omit<PageMeta, 'text' | 'version'> {
	const { frontmatter } = parse;
	// A description shows under the title, so the properties leave it out, like the title.
	const description = noteDescription(frontmatter, Infinity);
	const properties = Object.entries(frontmatter)
		.filter(
			([key]) =>
				key !== 'tags' &&
				key !== 'tag' &&
				key !== 'title' &&
				!(key === 'description' && description)
		)
		.map(([key, value]) => ({ key, value: propertyText(value) }));
	return {
		title: textTitle(frontmatter, parse.headings),
		description,
		properties,
		targets: parse.targets ?? null
	};
}

/** The title the page shows: the text's own, else the file name. */
export function pageTitle(meta: Pick<PageMeta, 'title'>, path: string): string {
	return meta.title ?? noteNameFromPath(path);
}
