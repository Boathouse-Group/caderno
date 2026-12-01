import { describe, expect, it } from 'vitest';
import { rendersNote, waitsForNote } from './loading.ts';

describe('waitsForNote', () => {
	it('is true on the way to a note or a built-in skill until the page has arrived', () => {
		expect(waitsForNote('/(notebook)/notes/[...path]', false)).toBe(true);
		expect(waitsForNote('/(notebook)/skills/[name]', false)).toBe(true);
	});

	it('is false once the page is about to be put in place, before the navigation ends', () => {
		expect(waitsForNote('/(notebook)/notes/[...path]', true)).toBe(false);
		expect(waitsForNote('/(notebook)/skills/[name]', true)).toBe(false);
	});

	it('is false on the way to a folder or another page, and with no navigation', () => {
		expect(waitsForNote('/(notebook)/folder/[...path]', false)).toBe(false);
		expect(waitsForNote('/(notebook)/search', false)).toBe(false);
		expect(waitsForNote(null, false)).toBe(false);
		expect(waitsForNote(undefined, false)).toBe(false);
	});
});

describe('rendersNote', () => {
	it('is true for a note and a built-in skill, the pages that render one', () => {
		expect(rendersNote('/(notebook)/notes/[...path]')).toBe(true);
		expect(rendersNote('/(notebook)/skills/[name]')).toBe(true);
	});

	it('is false for the other pages of the notebook and for no route', () => {
		expect(rendersNote('/(notebook)/notes')).toBe(false);
		expect(rendersNote('/(notebook)/folder/[...path]')).toBe(false);
		expect(rendersNote('/(notebook)/skills/[name]/edit')).toBe(false);
		expect(rendersNote('/(notebook)/search')).toBe(false);
		expect(rendersNote(null)).toBe(false);
		expect(rendersNote(undefined)).toBe(false);
	});
});
