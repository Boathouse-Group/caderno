/**
 * The link and tag syntax the renderer and the note analysis share. It sits apart from
 * `extract.ts`, so the browser's renderer core loads without the analysis and its YAML reader.
 */

/**
 * `[[target#heading|alias]]`. No part holds `[`, as in Obsidian, so a `[[` left open stops at
 * the next `[` instead of running to the end of the line from each `[[`.
 */
export const WIKILINK = /\[\[([^[\]|#\n]+)(?:#([^[\]|\n]*))?(?:\|([^[\]\n]*))?\]\]/g;
export const INLINE_TAG = /(?:^|[\s(])#([\p{L}_][\p{L}\p{N}_\-/]*)/gu;
