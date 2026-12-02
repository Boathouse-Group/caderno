import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { stopBrowserRenderer } from '#lib/markdown/browser/render-in-browser.ts';
import { corpus } from '#lib/markdown/browser/corpus.ts';
import { mixedNote } from '#lib/markdown/mixed-note.ts';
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
		byOther: false,
		connectionName: null,
		createdAt: new Date('2026-12-01T10:00:00Z')
	};
}

/** The page of a note with two versions, showing one of them, as its load sends it. */
function props(shown: number, content: string, rendered: typeof RENDER | null = RENDER): PageProps {
	const data = {
		path: 'Plan.md',
		title: 'Plan now',
		versions: [version(2), version(1)],
		current: 2,
		shown: {
			version: shown,
			createdAt: new Date('2026-12-01T10:00:00Z'),
			content,
			render: rendered
		},
		noteSize: 'medium'
	};
	// The layouts' data is left out: the page does not read it.
	return { data: data as unknown as PageData, form: null, params: { path: 'Plan.md' } };
}

const content = () => document.querySelector<HTMLElement>('[data-testid="history-content"]');

afterEach(() => {
	stopBrowserRenderer();
});

const heading = () => document.querySelector('[data-testid="history-version-title"]');

describe('the history page', () => {
	it('renders the version in the browser from its markdown', async () => {
		await render(Page, props(1, '**First** and $x^2$.'));
		expect(content()?.querySelector('noscript')).not.toBeNull();
		await expect
			.poll(() => content()?.querySelector('strong')?.textContent, { timeout: 30_000 })
			.toBe('First');
		expect(content()?.querySelector('math')).not.toBeNull();
	});

	it('shows the plain text under the notice when the server sends no render input', async () => {
		await render(Page, props(1, '**First** words.', null));
		expect(content()?.querySelector('.note-plain')?.textContent).toContain('**First** words.');
		expect(content()?.querySelector('strong')).toBeNull();
		// No render, no title of the text: the file name stays.
		expect(heading()?.textContent).toBe('Plan');
	});

	it('titles the version with its own title once rendered, and with the file name before', async () => {
		const screen = await render(Page, props(1, '---\ntitle: Old plan\n---\n# A heading'));
		expect(heading()?.textContent).toBe('Plan');
		expect(document.title).toContain('Plan');
		await expect.poll(() => heading()?.textContent, { timeout: 30_000 }).toBe('Old plan');
		expect(document.title).toContain('Old plan');
		// The back link names the note by its title now.
		expect(document.querySelector('aside a')?.textContent?.trim()).toBe('Plan now');
		// The next version starts again from the file name, then takes its own title.
		await screen.rerender(props(2, '# Second title\n\nWords.'));
		expect(heading()?.textContent).toBe('Plan');
		await expect.poll(() => heading()?.textContent, { timeout: 30_000 }).toBe('Second title');
	});

	it('never shows the text of the version before under the header of the next one', async () => {
		const screen = await render(Page, props(1, '**First** words.'));
		await expect
			.poll(() => content()?.querySelector('strong')?.textContent, { timeout: 30_000 })
			.toBe('First');
		await screen.rerender(props(2, '**Second** words.'));
		expect(content()?.textContent).not.toContain('First');
		await expect
			.poll(() => content()?.querySelector('strong')?.textContent, { timeout: 30_000 })
			.toBe('Second');
	});

	it('keeps the body of the version shown when the page data reloads', async () => {
		const screen = await render(Page, props(1, '**First** words.'));
		await expect
			.poll(() => content()?.querySelector('strong')?.textContent, { timeout: 30_000 })
			.toBe('First');
		const before = content();
		await screen.rerender(props(1, '**First** words.'));
		expect(content()).toBe(before);
	});

	it('shows its own loading state over the version only, past the delay', async () => {
		await render(Page, props(1, mixedNote(150_000)));
		const busy = () => document.querySelector('[data-testid="note-loading-content"]');
		expect(busy()?.getAttribute('aria-busy')).toBe('true');
		// The list of versions stays outside it.
		expect(busy()?.contains(document.querySelector('[data-testid="history-list"]'))).toBe(false);
		await expect
			.poll(() => document.querySelector('[data-testid="note-loading"]'), { timeout: 5_000 })
			.not.toBeNull();
		await expect.poll(() => busy()?.getAttribute('aria-busy'), { timeout: 60_000 }).toBe('false');
		expect(document.querySelector('[data-testid="note-loading"]')).toBeNull();
	});
});
