import { describe, expect, it } from 'vitest';
import { LARGE_NOTE_BYTES, largeNoteKb, MAX_NOTE_BYTES, noteBytes } from './limits';

describe('largeNoteKb', () => {
	it('is null up to 64 KB, and never says 64 above it', () => {
		expect(LARGE_NOTE_BYTES).toBe(65_536);
		expect(largeNoteKb(0)).toBeNull();
		expect(largeNoteKb(65_536)).toBeNull();
		expect(largeNoteKb(65_537)).toBe(65);
		expect(largeNoteKb(70 * 1024)).toBe(70);
		expect(largeNoteKb(MAX_NOTE_BYTES)).toBe(256);
	});

	it('counts bytes of UTF-8, not characters', () => {
		expect(largeNoteKb(noteBytes('é'.repeat(32_768)))).toBeNull();
		expect(largeNoteKb(noteBytes('é'.repeat(32_769)))).toBe(65);
	});
});
