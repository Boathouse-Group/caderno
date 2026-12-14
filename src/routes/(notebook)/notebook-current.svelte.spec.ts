import { createRawSnippet } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '@fontsource-variable/dm-sans';
import '../layout.css';
import { folderLabel, type FolderRef } from '#lib/notes/shared-folder.ts';
import { m } from '#lib/paraglide/messages.js';
import Layout from './+layout.svelte';
import type { LayoutProps } from './$types';

/*
 * What the sidebar marks, and where "New note" and "New folder" start, when the address has another
 * path than the one the page loaded: `@Garden/…` opens a shared folder at every place.
 */

vi.mock('$app/navigation', () => ({
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	goto: vi.fn(),
	invalidate: vi.fn(),
	invalidateAll: vi.fn(),
	onNavigate: vi.fn()
}));
interface Shown {
	data: Record<string, unknown>;
	params: Record<string, string>;
}
const state = vi.hoisted(() => {
	const shown: Shown = { data: {}, params: {} };
	return {
		page: {
			...shown,
			form: null,
			route: { id: '/(notebook)/notes' },
			state: {},
			status: 200,
			url: new URL('http://localhost/notes')
		},
		navigating: { to: null }
	};
});
vi.mock('$app/state', () => state);
vi.mock('$app/env/public', () => ({ PUBLIC_APP_NAME: 'App' }));
vi.mock('#lib/markdown/browser/preload.ts', () => ({ preloadRendererWhenIdle: () => {} }));

const folders: FolderRef[] = [
	{ id: '1', path: 'Projects' },
	{
		id: '2',
		path: 'Projects/Garden',
		shared: { kind: 'share', ownerName: 'Ana', root: 'Projects/Garden' }
	}
];

const props = (): LayoutProps =>
	({
		data: {
			folders,
			order: 'name',
			folderPosition: 'first',
			notes: [{ path: 'Projects/Garden/Plan.md' }, { path: 'Loose.md' }],
			builtInSkills: [],
			targets: folders,
			sidebar: null,
			sidebarWidth: null,
			stamp: 's'
		},
		children: createRawSnippet(() => ({ render: () => '<h1>Plan</h1>' })),
		params: {}
	}) as unknown as LayoutProps;

/** The note page at the address `path`, which loaded the note at `loaded`, or nothing. */
function open(path: string, loaded?: string) {
	state.page.route.id = '/(notebook)/notes/[...path]';
	state.page.params = { path };
	state.page.data = loaded ? { note: { id: 'n', path: loaded } } : {};
}

beforeEach(async () => {
	await page.viewport(1280, 900);
});
afterEach(() => {
	state.page.route.id = '/(notebook)/notes';
	state.page.params = {};
	state.page.data = {};
});

const marked = () =>
	[...document.querySelectorAll('[data-testid="note-link"][aria-current="page"]')].map((a) =>
		a.textContent?.trim()
	);
const openFolders = () =>
	[...document.querySelectorAll('details[open] > summary')].map((s) => s.textContent?.trim());

describe('the note on screen, opened by the address with the @', () => {
	it('is marked in the tree, in its open folders', async () => {
		open('@Garden/Plan.md', 'Projects/Garden/Plan.md');
		await render(Layout, props());
		expect(marked()).toEqual(['Plan']);
		expect(openFolders()).toEqual(['Projects', expect.stringContaining('Garden')]);
	});

	it.each([
		['note', m.notes_new_note()],
		['folder', m.notes_new_folder()]
	])('gives its folder to a new %s', async (kind, button) => {
		open('@Garden/Plan.md', 'Projects/Garden/Plan.md');
		await render(Layout, props());
		await page.getByRole('button', { name: button }).first().click();
		await expect
			.element(page.getByTestId(`create-${kind}-dialog`).getByRole('combobox'))
			.toHaveTextContent(folderLabel(folders[1]));
		const id = document.querySelector<HTMLInputElement>('input[name="folderId"]');
		expect(id?.value).toBe('2');
	});

	it('is the one of the address when the page loaded none', async () => {
		open('Projects/Garden/Gone.md');
		await render(Layout, props());
		expect(marked()).toEqual([]);
		expect(openFolders()).toEqual(['Projects', expect.stringContaining('Garden')]);
	});
});
