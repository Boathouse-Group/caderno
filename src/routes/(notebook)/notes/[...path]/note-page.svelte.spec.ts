import { expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../../layout.css';
import Page from './+page.svelte';
import type { PageData, PageProps } from './$types';

// The page runs outside the app: no navigation, no page state, and a fixed brand.
vi.mock('$app/navigation', () => ({
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	goto: vi.fn(),
	invalidate: vi.fn(),
	invalidateAll: vi.fn(),
	replaceState: vi.fn()
}));
vi.mock('$app/state', () => ({
	page: { state: {}, status: 200, form: null, url: new URL('http://localhost/') },
	navigating: { to: null },
	updated: { current: false }
}));
vi.mock('$app/env/public', () => ({ PUBLIC_APP_NAME: 'App' }));

/** The note's page as its load sends it to someone who may only read it. */
function props(path: string): PageProps {
	const data = {
		folders: [],
		targets: [],
		note: {
			id: 'n',
			path,
			version: 1,
			updatedAt: new Date('2026-12-01T10:00:00Z'),
			isProtected: false,
			shared: false,
			mountRoot: null,
			favourite: false,
			canChange: false,
			teamHistoryPath: null,
			title: 'Ata',
			description: null,
			tags: [],
			properties: [],
			content: 'Texto.',
			render: null,
			movedLinks: [],
			builtInCopy: null
		},
		noteSize: 15,
		edit: {
			form: {
				id: 'edit',
				valid: true,
				posted: false,
				errors: {},
				data: { content: 'Texto.', version: 1, noteId: 'n' }
			}
		}
	} as unknown as PageData;
	return { data, form: null, params: { path } };
}

const WORDS = 'Uma pasta com um nome muito comprido que não cabe na barra lateral';
const UNBROKEN = 'Pasta_sem_espaços_'.repeat(8);

it.each([390, 1024, 1440])('shows every folder of the path in full at %i px', async (width) => {
	await page.viewport(width, 900);
	await render(Page, props(`Projetos/${WORDS}/${UNBROKEN}/Ata.md`));
	const trail = document.querySelector('nav ol')!;
	const links = [...trail.querySelectorAll('a')];
	expect(links.map((a) => a.textContent?.trim())).toEqual(['Projetos', WORDS, UNBROKEN]);
	// Above the title, inside the page, with nothing cut.
	expect(trail.getBoundingClientRect().bottom).toBeLessThanOrEqual(
		document.querySelector('h1')!.getBoundingClientRect().top
	);
	for (const link of links) {
		const box = link.getBoundingClientRect();
		expect(box.right).toBeLessThanOrEqual(trail.getBoundingClientRect().right);
		expect(link.scrollWidth).toBeLessThanOrEqual(Math.ceil(box.width));
	}
	expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
		document.documentElement.clientWidth
	);
});
