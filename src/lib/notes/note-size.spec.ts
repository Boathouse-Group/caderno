import { describe, expect, it } from 'vitest';
import {
	DEFAULT_NOTE_SIZE,
	noteSize,
	noteSizeCookie,
	noteSizePercent,
	noteSizeStep,
	stepNoteSize
} from './note-size.ts';

describe('noteSize', () => {
	it('reads only the four known sizes, and the default otherwise', () => {
		expect(noteSize('13')).toBe(13);
		expect(noteSize('19')).toBe(19);
		for (const value of ['14', '20', '', '17px', ' 17', '1e1', undefined, null, 17]) {
			expect(noteSize(value)).toBe(DEFAULT_NOTE_SIZE);
		}
	});
});

describe('noteSizeStep', () => {
	it('reads only the three steps', () => {
		expect(noteSizeStep('smaller')).toBe('smaller');
		expect(noteSizeStep('bigger')).toBe('bigger');
		expect(noteSizeStep('reset')).toBe('reset');
		expect(noteSizeStep('huge')).toBeNull();
		expect(noteSizeStep(null)).toBeNull();
	});
});

describe('stepNoteSize', () => {
	it('moves one size at a time and stops at both ends', () => {
		expect(stepNoteSize(15, 'bigger')).toBe(17);
		expect(stepNoteSize(17, 'bigger')).toBe(19);
		expect(stepNoteSize(19, 'bigger')).toBe(19);
		expect(stepNoteSize(15, 'smaller')).toBe(13);
		expect(stepNoteSize(13, 'smaller')).toBe(13);
	});

	it('goes back to the default on reset', () => {
		expect(stepNoteSize(19, 'reset')).toBe(15);
		expect(stepNoteSize(13, 'reset')).toBe(15);
	});
});

describe('noteSizePercent', () => {
	it('is a share of the default', () => {
		expect([13, 15, 17, 19].map((s) => noteSizePercent(s as 13))).toEqual([87, 100, 113, 127]);
	});
});

describe('noteSizeCookie', () => {
	it('lasts a year on every path, and is secure on HTTPS', () => {
		expect(noteSizeCookie(17, true)).toBe(
			'note-size=17; Path=/; Max-Age=31536000; SameSite=Lax; Secure'
		);
		expect(noteSizeCookie(13, false)).toBe('note-size=13; Path=/; Max-Age=31536000; SameSite=Lax');
	});
});
