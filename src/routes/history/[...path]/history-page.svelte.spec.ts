import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../layout.css';
import type { AfterNavigate, OnNavigate } from '$app/navigation';
import { NOTE_ARRIVAL, NoteArrival } from '#lib/notes/arrival.svelte.ts';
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

	it('keeps the title of the version shown when its own link is followed and the page data is replaced', async () => {
		// The history opens on the current version; its link in the list leads to the same page.
		const text = '---\ntitle: Old plan\n---\n# A heading';
		const screen = await render(Page, props(2, text));
		await expect.poll(() => heading()?.textContent, { timeout: 30_000 }).toBe('Old plan');
		await screen.rerender(props(2, text));
		expect(heading()?.textContent).toBe('Old plan');
		expect(document.title).toContain('Old plan');
		// Another version takes its own title, and the first again when it is chosen back.
		await screen.rerender(props(1, '# First title\n\nWords.'));
		await expect.poll(() => heading()?.textContent, { timeout: 30_000 }).toBe('First title');
		await screen.rerender(props(2, text));
		await expect.poll(() => heading()?.textContent, { timeout: 30_000 }).toBe('Old plan');
	});

	it('shows the title of the version once: the body leaves out the heading that holds it', async () => {
		await render(Page, props(1, '# Second title\n\nWords.'));
		await expect.poll(() => heading()?.textContent, { timeout: 30_000 }).toBe('Second title');
		await expect.poll(() => content()?.textContent?.trim(), { timeout: 30_000 }).toBe('Words.');
		expect(content()?.querySelector('h1')).toBeNull();
	});

	it('keeps the height of the heading when the file name gives way to the version title', async () => {
		// A title with glyphs from other fonts must not make the line taller than the file name's.
		await render(Page, props(1, '---\ntitle: 日本語 😀 Ωμέγα Zażółć\n---\n# A heading'));
		const lineHeight = () => getComputedStyle(heading()!).lineHeight;
		const before = { height: heading()!.getBoundingClientRect().height, line: lineHeight() };
		expect(heading()?.textContent).toBe('Plan');
		await expect.poll(() => heading()?.textContent, { timeout: 30_000 }).toContain('日本語');
		expect(heading()!.getBoundingClientRect().height).toBe(before.height);
		expect(lineHeight()).toBe(before.line);
	});

	describe('the place a navigation asked for', () => {
		/** A page far taller than the window, so that a scroll far down is possible. */
		function tallPage() {
			const tall = document.createElement('div');
			tall.style.height = '6000px';
			document.body.append(tall);
			return tall;
		}

		const to = (url: string, scroll: { x: number; y: number } | null) => ({
			url: new URL(url, location.href),
			params: {},
			route: { id: '/history/[...path]' },
			scroll
		});

		afterEach(() => {
			scrollTo({ top: 0, behavior: 'instant' });
		});

		it('is reached once the version is in place: the scroll of Back, as SvelteKit left it undone', async () => {
			const tall = tallPage();
			const arrival = new NoteArrival();
			arrival.navigating({
				type: 'popstate',
				to: to('/history/Plan.md?v=1', { x: 0, y: 1200 })
			} as OnNavigate);
			await render(Page, {
				props: props(1, '**First** words.'),
				context: new Map([[NOTE_ARRIVAL, arrival]])
			});
			arrival.arrived({ type: 'popstate', to: to('/history/Plan.md?v=1', null) } as AfterNavigate);
			// The version is not in the page yet: the scroll waits for it.
			expect(scrollY).toBe(0);
			await expect
				.poll(() => content()?.querySelector('strong')?.textContent, { timeout: 30_000 })
				.toBe('First');
			await expect.poll(() => scrollY).toBe(1200);
			tall.remove();
		});

		it('is reached once the version is in place: the heading an address names', async () => {
			const tall = tallPage();
			scrollTo({ top: 0, behavior: 'instant' });
			const arrival = new NoteArrival();
			const filler = Array.from({ length: 150 }, (_, i) => `Paragraph ${i}. `.repeat(20));
			const note = `**First** words.\n\n${filler.join('\n\n')}\n\n## Bottom\n\nEnd.`;
			arrival.navigating({
				type: 'link',
				to: to('/history/Plan.md?v=1#user-content-h-bottom', null)
			} as OnNavigate);
			await render(Page, {
				props: props(1, note),
				context: new Map([[NOTE_ARRIVAL, arrival]])
			});
			arrival.arrived({
				type: 'link',
				to: to('/history/Plan.md?v=1#user-content-h-bottom', null)
			} as AfterNavigate);
			// The page lands at the top, and the heading is reached once the version is in place.
			expect(scrollY).toBe(0);
			await expect
				.poll(() => document.getElementById('user-content-h-bottom'), { timeout: 10_000 })
				.not.toBeNull();
			await expect.poll(() => scrollY, { timeout: 5_000 }).toBeGreaterThan(1000);
			tall.remove();
		});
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
