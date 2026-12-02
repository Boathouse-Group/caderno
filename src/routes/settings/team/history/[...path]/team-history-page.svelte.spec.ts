import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../../layout.css';
import { stopBrowserRenderer } from '#lib/markdown/browser/render-in-browser.ts';
import { corpus } from '#lib/markdown/browser/corpus.ts';
import Page from './+page.svelte';
import type { PageData, PageProps } from './$types';

// The page runs outside the app: its form posts nowhere, and the brand is a fixed name.
vi.mock('$app/forms', () => ({ enhance: () => ({ destroy() {} }) }));
vi.mock('$app/env/public', () => ({ PUBLIC_APP_NAME: 'App' }));

const WORDS = corpus()[0].words;
const RENDER = { context: { notes: new Map() }, words: WORDS };

function version(n: number) {
	return {
		version: n,
		kind: 'update',
		actor: 'Ana',
		via: null,
		createdAt: new Date('2026-12-01T10:00:00Z')
	};
}

/** The history of a team note with two versions, showing one of them, as its load sends it. */
function props(shown: number, content: string): PageProps {
	const data = {
		path: 'Team/Plan.md',
		notePath: 'Team/Plan.md',
		title: 'Plan now',
		versions: [version(2), version(1)],
		current: 2,
		ended: false,
		shown: {
			version: shown,
			createdAt: new Date('2026-12-01T10:00:00Z'),
			content,
			render: RENDER
		},
		noteSize: 'medium'
	};
	return { data: data as unknown as PageData, form: null, params: { path: 'Team/Plan.md' } };
}

const heading = () => document.querySelector('[data-testid="history-version-title"]');

afterEach(() => {
	stopBrowserRenderer();
});

describe('the team history page', () => {
	it('keeps the title of the version shown when the page data is replaced, and changes it with the version', async () => {
		const text = '---\ntitle: Old plan\n---\n# A heading';
		const screen = await render(Page, props(2, text));
		expect(heading()?.textContent).toBe('Plan');
		await expect.poll(() => heading()?.textContent, { timeout: 30_000 }).toBe('Old plan');
		await screen.rerender(props(2, text));
		expect(heading()?.textContent).toBe('Old plan');
		expect(document.title).toContain('Old plan');
		await screen.rerender(props(1, '# First title\n\nWords.'));
		await expect.poll(() => heading()?.textContent, { timeout: 30_000 }).toBe('First title');
	});
});
