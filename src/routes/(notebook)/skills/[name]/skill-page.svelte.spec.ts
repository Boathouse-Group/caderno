import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { stopBrowserRenderer } from '#lib/markdown/browser/render-in-browser.ts';
import { corpus } from '#lib/markdown/browser/corpus.ts';
import Page from './+page.svelte';
import type { PageData, PageProps } from './$types';

// The page runs outside the app: no address to replace, no page state, and a fixed brand.
vi.mock('$app/navigation', () => ({ replaceState: vi.fn() }));
vi.mock('$app/state', () => ({ page: { state: {}, url: new URL('http://localhost/') } }));
vi.mock('$app/env/public', () => ({ PUBLIC_APP_NAME: 'App' }));

const WORDS = corpus()[0].words;

/** A built-in skill's page, as its load sends it. */
function props(content: string): PageProps {
	const data = {
		name: 'note-conventions',
		description: 'How notes are named.',
		content,
		render: { context: { notes: new Map() }, words: WORDS },
		copyPath: null,
		reset: false,
		noteSize: 'medium'
	};
	// The layouts' data is left out: the page does not read it.
	return { data: data as unknown as PageData, form: null, params: { name: 'note-conventions' } };
}

const content = () => document.querySelector<HTMLElement>('[data-testid="built-in-skill-content"]');

afterEach(() => {
	stopBrowserRenderer();
});

describe('the page of a built-in skill', () => {
	it('renders the skill text in the browser from its markdown', async () => {
		await render(
			Page,
			props('# Note conventions\n\n## Folders and names\n\n- One **folder** each.')
		);
		expect(content()?.querySelector('noscript')).not.toBeNull();
		await expect
			.poll(() => content()?.querySelector('h2')?.textContent, { timeout: 30_000 })
			.toBe('Folders and names');
		expect(content()?.querySelector('li strong')?.textContent).toBe('folder');
		expect(document.querySelector('h1')?.textContent).toBe('note-conventions');
	});
});
