import { describe, expect, it } from 'vitest';
import { folderItems } from './folder-items.ts';

describe('folderItems', () => {
	it('offers the top of the notebook first, as the empty value, then each folder', () => {
		const items = folderItems(['Projects', 'Projects/Kitchen']);
		expect(items.map((i) => i.value)).toEqual(['', 'Projects', 'Projects/Kitchen']);
		expect(items[0].label).not.toBe('');
		expect(items[2].label).toBe('Projects/Kitchen');
	});

	it('leaves the top out inside a shared folder', () => {
		expect(folderItems(['@Trip', '@Trip/Days'], false).map((i) => i.value)).toEqual([
			'@Trip',
			'@Trip/Days'
		]);
	});
});
