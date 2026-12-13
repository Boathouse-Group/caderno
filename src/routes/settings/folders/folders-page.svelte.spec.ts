import { expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../layout.css';
import Page from './+page.svelte';
import type { PageData, PageProps } from './$types';

// The page runs outside the app: the brand is a fixed name.
vi.mock('$app/env/public', () => ({ PUBLIC_APP_NAME: 'App' }));

it('shows the skill icon for the protected notes that are skills', async () => {
	const data = { folders: [], notes: ['Ideias.md', 'Projetos/Skills/Regras.md'] };
	await render(Page, { data: data as unknown as PageData, form: null, params: {} } as PageProps);
	const icons = [...document.querySelectorAll('[data-testid="protected-note"]')].map((link) => {
		const icon = link.querySelector('svg')!;
		expect([...icon.classList]).toEqual(expect.arrayContaining(['size-5', 'text-navy']));
		return icon.getAttribute('aria-label') ?? 'note';
	});
	expect(icons).toEqual(['note', 'Skill']);
});
