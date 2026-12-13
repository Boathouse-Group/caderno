/**
 * The largest note, in bytes of UTF-8. Every write keeps a full copy as a version, and the
 * search index of a note must stay under PostgreSQL's 1 MB tsvector limit, which text of
 * short distinct words reaches at about 2.4 times its size. Imports use the same cap per file.
 */
export const MAX_NOTE_BYTES = 256 * 1024;

/** The cap in kilobytes, for messages. */
export const MAX_NOTE_KB = MAX_NOTE_BYTES / 1024;

/**
 * A note above this many bytes is large: the editor and the connector say its size and suggest
 * a split. Nothing is refused below the cap.
 */
export const LARGE_NOTE_BYTES = 64 * 1024;

export function noteBytes(content: string): number {
	return new TextEncoder().encode(content).length;
}

/**
 * The size to say of a large note, in kilobytes, or null for a note that is not large. Rounded
 * up, as in the refusal of a note above the cap, so it is always more than the threshold.
 */
export function largeNoteKb(bytes: number): number | null {
	return bytes > LARGE_NOTE_BYTES ? Math.ceil(bytes / 1024) : null;
}
