import { describe, expect, it } from 'vitest';
import { folderBadgeText } from './folder-badge.ts';

const labels = { all: 'All folders', none: 'No folders' };

describe('folderBadgeText', () => {
	it('names the folders a connection is limited to', () => {
		expect(folderBadgeText(['Work', 'Home'], labels)).toBe('Work, Home');
	});

	it('says all folders when the connection is not limited', () => {
		expect(folderBadgeText(null, labels)).toBe('All folders');
		expect(folderBadgeText(undefined, labels)).toBe('All folders');
	});

	it('says no folders when every chosen folder is gone (#149)', () => {
		expect(folderBadgeText([], labels)).toBe('No folders');
	});
});
