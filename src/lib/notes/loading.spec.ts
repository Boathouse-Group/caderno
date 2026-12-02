import { describe, expect, it } from 'vitest';
import { rendersNote } from './loading.ts';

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
