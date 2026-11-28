/**
 * The largest note, in bytes of UTF-8. Every write keeps a full copy as a version, and the
 * search index of a note must stay under PostgreSQL's 1 MB tsvector limit, which text of
 * short distinct words reaches at about 2.4 times its size. Imports use the same cap per file.
 */
export const MAX_NOTE_BYTES = 256 * 1024;

/** The cap in kilobytes, for messages. */
export const MAX_NOTE_KB = MAX_NOTE_BYTES / 1024;

export function noteBytes(content: string): number {
	return new TextEncoder().encode(content).length;
}
