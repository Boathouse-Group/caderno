import { expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../layout.css';
import Page from './+page.svelte';
import type { PageData, PageProps } from './$types';

// The page runs outside the app: no navigation, no page state, and a fixed brand.
vi.mock('$app/navigation', () => ({
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	goto: vi.fn(),
	invalidateAll: vi.fn(),
	replaceState: vi.fn()
}));
vi.mock('$app/state', () => ({
	page: { state: {}, status: 200, form: null, url: new URL('http://localhost/') },
	navigating: { to: null },
	updated: { current: false }
}));
vi.mock('$app/env/public', () => ({ PUBLIC_APP_NAME: 'App' }));

/** A folder's page with these notes, as its load sends it to someone who may only read it. */
async function show(
	path: string,
	notes: string[],
	builtIn: string[] = [],
	form: PageProps['form'] = null
) {
	const data = {
		path,
		shared: null,
		own: null,
		canShare: false,
		share: {
			form: {
				id: 'share',
				valid: false,
				posted: false,
				errors: {},
				data: { folderId: '', email: '', access: 'read' }
			}
		},
		newSkill: null,
		skills: builtIn.length
			? { builtIn: builtIn.map((name) => ({ name, description: 'When.' })), copies: {} }
			: null,
		shareInPage: false,
		canCreate: false,
		canChange: false,
		targets: [],
		moveParents: [],
		moveWarnings: {},
		moveInPage: false,
		subfolders: [],
		notes: notes.map((note) => ({ path: note, updatedAt: new Date('2026-12-01T10:00:00Z') }))
	} as unknown as PageData;
	await render(Page, { data, form, params: { path } });
	return [...document.querySelectorAll('[data-testid="folder-contents"] a')].map((link) => {
		const icon = link.querySelector('svg')!;
		expect([...icon.classList]).toEqual(expect.arrayContaining(['size-6', 'text-navy']));
		return [link.getAttribute('data-testid'), icon.getAttribute('aria-label') ?? 'note'];
	});
}

it('shows the skill icon for the notes and the built-in skills of a Skills folder', async () => {
	expect(await show('Skills', ['Skills/tom.md'], ['note-conventions'])).toEqual([
		['note-link', 'Skill'],
		['built-in-skill-link', 'Skill']
	]);
});

it('shows the skill icon in the Skills folder of another folder', async () => {
	expect(await show('Projetos/Skills', ['Projetos/Skills/Regras.md'])).toEqual([
		['note-link', 'Skill']
	]);
});

it.each(['Projetos', 'Skills/Antigas'])('keeps the note icon in %s', async (folder) => {
	expect(await show(folder, [`${folder}/Cartas.md`])).toEqual([['note-link', 'note']]);
});

it('says why a folder that holds a shared folder does not become private', async () => {
	await show('Obra', [], [], { markError: { code: 'private_share' } });
	expect(document.querySelector('[data-testid="mark-refused"]')?.textContent?.trim()).toBe(
		'A shared folder cannot go inside a private folder. Stop sharing it first.'
	);
});
