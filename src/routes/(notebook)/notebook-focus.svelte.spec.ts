import { createRawSnippet } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '@fontsource-variable/dm-sans';
import '../layout.css';
import Layout from './+layout.svelte';
import type { LayoutData, LayoutProps } from './$types';

/* The keyboard focus in the tree when a refresh of the data moves the row that has it. */

vi.mock('$app/navigation', () => ({
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	goto: vi.fn(),
	invalidate: vi.fn(),
	invalidateAll: vi.fn(),
	onNavigate: vi.fn()
}));
vi.mock('$app/state', () => ({
	page: {
		data: {},
		form: null,
		params: {},
		route: { id: '/(notebook)/notes' },
		state: {},
		status: 200,
		url: new URL('http://localhost/notes')
	},
	navigating: { to: null }
}));
vi.mock('$app/env/public', () => ({ PUBLIC_APP_NAME: 'App' }));
vi.mock('#lib/markdown/browser/preload.ts', () => ({ preloadRendererWhenIdle: () => {} }));

const folders = [
	{ path: 'Projetos', isPrivate: false },
	{ path: 'Receitas', isPrivate: false }
];

/** The notes' times: the data of a refresh differs from the one before only in these. */
const data = (changed: Record<string, number>) =>
	({
		folders,
		order: 'changed',
		notes: Object.entries(changed).map(([path, time]) => ({ path, changed: time })),
		builtInSkills: [],
		targets: [],
		sidebar: null,
		sidebarWidth: null,
		stamp: 's'
	}) as unknown as LayoutData;

const props = (changed: Record<string, number>): LayoutProps => ({
	data: data(changed),
	children: createRawSnippet(() => ({ render: () => '<h1>Nota</h1>' })),
	params: {}
});

const before = {
	'Ata.md': 1,
	'Meio.md': 2,
	'Zelo.md': 3,
	'Projetos/Plano.md': 6,
	'Receitas/Arroz.md': 5
};

const link = (name: string) =>
	[...document.querySelectorAll<HTMLElement>('[data-testid="note-link"]')].find(
		(a) => a.textContent?.trim() === name
	)!;
const summary = (name: string) =>
	[...document.querySelectorAll<HTMLElement>('summary')].find(
		(s) => s.textContent?.trim() === name
	)!;
const rows = () =>
	[...document.querySelectorAll('summary, [data-testid="note-link"]')].map((row) =>
		row.textContent?.trim()
	);

beforeEach(async () => {
	await page.viewport(1280, 900);
});

describe('the focus in the tree when a refresh moves rows', () => {
	it.each([
		['the last note, which becomes the newest', () => link('Ata'), { ...before, 'Ata.md': 9 }],
		['the first note, which becomes the oldest', () => link('Zelo'), { ...before, 'Zelo.md': 0 }],
		['a note in the middle, whose neighbours move', () => link('Meio'), { ...before, 'Ata.md': 9 }],
		[
			'the last folder, which becomes the newest',
			() => summary('Receitas'),
			{ ...before, 'Receitas/Arroz.md': 9 }
		],
		[
			'the first folder, which becomes the oldest',
			() => summary('Projetos'),
			{ ...before, 'Projetos/Plano.md': 0 }
		]
	])('stays on %s', async (_, target, after) => {
		const screen = await render(Layout, props(before));
		const row = target();
		row.focus();
		expect(document.activeElement === row).toBe(true);
		const order = rows();

		await screen.rerender(props(after));

		expect(rows()).not.toEqual(order);
		expect(row.isConnected).toBe(true);
		expect(document.activeElement === row).toBe(true);
	});

	it('is not taken from an element outside the tree', async () => {
		const screen = await render(Layout, props(before));
		const home = document.querySelector<HTMLElement>('[data-testid="notes-home"]')!;
		home.focus();
		expect(document.activeElement === home).toBe(true);

		await screen.rerender(props({ ...before, 'Ata.md': 9 }));

		expect(document.activeElement === home).toBe(true);
	});

	it('is not given back to a row when the focus was not inside the tree', async () => {
		const screen = await render(Layout, props(before));
		(document.activeElement as HTMLElement | null)?.blur();

		await screen.rerender(props({ ...before, 'Ata.md': 9 }));

		expect(document.activeElement === document.body).toBe(true);
	});
});
