import { describe, expect, it } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import { folderItems } from './folder-items.ts';

describe('folderItems', () => {
	it('offers the top of the notebook first, as the empty value, then each folder', () => {
		const items = folderItems([{ path: 'Projects' }, { path: 'Projects/Kitchen' }]);
		expect(items.map((i) => i.value)).toEqual(['', 'Projects', 'Projects/Kitchen']);
		expect(items[0].label).not.toBe('');
		expect(items[2].label).toBe('Projects/Kitchen');
	});

	it('leaves the top out inside a shared folder', () => {
		const items = folderItems([{ path: '@Trip' }, { path: '@Trip/Days' }], false);
		expect(items.map((i) => i.value)).toEqual(['@Trip', '@Trip/Days']);
		expect(items.map((i) => i.label)).toEqual(['Trip', 'Trip/Days']);
	});

	it('says whose a shared folder is, since an own folder can have its name', () => {
		const shared = { kind: 'share', ownerName: 'Ana', root: '@Trip' } as const;
		const team = { kind: 'team', ownerName: 'Trip', root: '@Trip' } as const;
		const labels = folderItems(
			[{ path: 'Trip' }, { path: '@Trip', shared }, { path: '@Trip', shared: team }],
			false
		).map((i) => i.label);
		expect(labels).toEqual([
			'Trip',
			m.folder_label_share({ folder: 'Trip', owner: 'Ana' }),
			m.folder_label_team({ folder: 'Trip' })
		]);
		expect(labels[1]).toContain('Ana');
		expect(new Set(labels).size).toBe(3);
	});
});
