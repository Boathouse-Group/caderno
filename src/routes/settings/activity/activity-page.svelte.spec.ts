import { expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../layout.css';
import Page from './+page.svelte';
import type { PageData, PageProps } from './$types';

// The page runs outside the app: the brand is a fixed name.
vi.mock('$app/env/public', () => ({ PUBLIC_APP_NAME: 'App' }));

it('shows a path that a connection made, deleted and made again', async () => {
	const change = (id: string, kind: string, version: number) => ({
		on: 'note',
		id,
		path: 'Plan.md',
		kind,
		version,
		createdAt: new Date('2026-12-01T10:00:00Z')
	});
	const data = {
		activity: [
			{
				id: 'c',
				name: 'Claude',
				kind: 'oauth',
				status: 'active',
				reads: 0,
				writes: 3,
				// The second note at the path starts at version 1 again.
				recent: [change('3', 'create', 1), change('2', 'delete', 2), change('1', 'create', 1)],
				changes: []
			}
		],
		folderChanges: [],
		folderNames: {}
	} as unknown as PageData;
	await render(Page, { data, form: null, params: {} } as PageProps);
	const lines = document.querySelectorAll('[data-testid="activity-card"] li');
	expect([...lines].map((l) => l.textContent?.includes('Plan.md'))).toEqual([true, true, true]);
});
