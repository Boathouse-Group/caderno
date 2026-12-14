import { expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../layout.css';
import Page from './+page.svelte';
import type { PageData, PageProps } from './$types';

// The page runs outside the app: no address to replace, no page state, and a fixed brand.
vi.mock('$app/navigation', () => ({ replaceState: vi.fn() }));
vi.mock('$app/state', () => ({ page: { state: {}, url: new URL('http://localhost/') } }));
vi.mock('$app/env/public', () => ({ PUBLIC_APP_NAME: 'App' }));

it('shows the skill icon for the skills of Favourites and Recent, and the note icon for the rest', async () => {
	const note = (path: string) => ({ path, updatedAt: new Date('2026-12-01T10:00:00Z') });
	const data = {
		folders: [],
		pendingShares: 0,
		connectorUrl: 'http://localhost/mcp',
		onboarding: {
			connected: true,
			activated: true,
			firstNote: null,
			templateUsed: null,
			notes: ['Ideias.md']
		},
		favourites: [note('Skills/tom.md')],
		recent: [
			{ ...note('Projetos/Skills/Regras.md'), version: 1, favourite: false },
			{ ...note('Skills/Antigas/Cartas.md'), version: 1, favourite: false },
			{ ...note('Projetos/Ideias.md'), version: 1, favourite: false }
		]
	} as unknown as PageData;
	await render(Page, { data, form: null, params: {} } as PageProps);
	const icons = [...document.querySelectorAll('[data-testid="note-card"]')].map((card) => {
		const icon = card.querySelector('a svg')!;
		expect([...icon.classList]).toEqual(
			expect.arrayContaining(['hidden', 'size-5', 'text-navy', 'sm:block'])
		);
		return icon.getAttribute('aria-label') ?? 'note';
	});
	expect(icons).toEqual(['Skill', 'Skill', 'note', 'note']);
});
