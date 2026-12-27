/**
 * The link, tag and front matter syntax the renderer, the note analysis and the outline of a note
 * being edited share. It sits apart from `extract.ts`, so the browser loads it without the analysis
 * and its YAML reader.
 */

/**
 * `[[target#heading|alias]]`. No part holds `[`, as in Obsidian, so a `[[` left open stops at
 * the next `[` instead of running to the end of the line from each `[[`.
 */
export const WIKILINK = /\[\[([^[\]|#\n]+)(?:#([^[\]|\n]*))?(?:\|([^[\]\n]*))?\]\]/g;
export const INLINE_TAG = /(?:^|[\s(])#([\p{L}_][\p{L}\p{N}_\-/]*)/gu;
/** The front matter block at the start of a note, fences included; the YAML is its first group. */
export const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
