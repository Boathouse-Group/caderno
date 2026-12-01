import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cdp } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { createRawSnippet, flushSync, tick } from 'svelte';
import { MARK_LINE_VIEWBOX } from '#lib/brand.ts';
import {
	announce,
	clearAnnouncement,
	live,
	liveRegionReady
} from '#lib/components/ui/live.svelte.ts';
import { NOTE_LOADING_DELAY } from '#lib/notes/loading.ts';
import NoteLoading from './NoteLoading.svelte';

const children = createRawSnippet(() => ({
	render: () => '<p data-testid="note-body">The note</p>'
}));

const withButton = createRawSnippet(() => ({
	render: () => '<p data-testid="note-body"><button data-testid="note-button">Open</button></p>'
}));

/** Moves the fake clock and lets Svelte apply what the timers changed. */
function wait(ms: number) {
	vi.advanceTimersByTime(ms);
	flushSync();
}

const region = () => document.querySelector('[data-testid="note-loading-region"]');
const busy = () => document.querySelector('[data-testid="note-loading-content"]');
const loader = () => document.querySelector('[data-testid="note-loading"]');
const body = () => document.querySelector<HTMLElement>('[data-testid="note-body"]');

async function setMotion(value: 'reduce' | 'no-preference') {
	await cdp().send('Emulation.setEmulatedMedia', {
		features: [{ name: 'prefers-reduced-motion', value }]
	});
}

describe('NoteLoading', () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('shows nothing before the delay, then the logo and the text in place of the note', async () => {
		await render(NoteLoading, { loading: true, children });
		expect(busy()?.getAttribute('aria-busy')).toBe('true');
		expect(busy()?.contains(body())).toBe(true);
		// Only the content is busy, and not a region that holds the loading state.
		expect(region()?.hasAttribute('aria-busy')).toBe(false);

		wait(NOTE_LOADING_DELAY - 1);
		expect(loader()).toBeNull();
		expect(body()?.closest('[inert]')).toBeNull();

		wait(1);
		expect(busy()?.contains(loader())).toBe(false);
		expect(loader()?.textContent).toContain('Loading the note…');
		expect(loader()?.getAttribute('aria-label')).toBe('Loading the note…');
		expect(loader()?.querySelector('p')?.getAttribute('aria-hidden')).toBe('true');
		expect(loader()?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
		expect(loader()?.querySelector('svg')?.getAttribute('viewBox')).toBe(MARK_LINE_VIEWBOX);
		expect(body()?.closest('[inert]')).not.toBeNull();
		expect(body() && getComputedStyle(body()!).visibility).toBe('hidden');
	});

	it('keeps the note in the layout, and the loading state in view wherever the page is scrolled', async () => {
		const tall = createRawSnippet(() => ({
			render: () => '<div data-testid="note-body" style="height: 3000px">The note</div>'
		}));
		const screen = await render(NoteLoading, { loading: true, children: tall });
		const before = body()!.getBoundingClientRect().height;
		wait(NOTE_LOADING_DELAY);
		try {
			expect(body()!.getBoundingClientRect().height).toBe(before);
			expect(document.documentElement.scrollHeight).toBeGreaterThanOrEqual(before);
			for (const top of [0, 1200, 2400]) {
				window.scrollTo({ top, behavior: 'instant' });
				const box = loader()!.getBoundingClientRect();
				expect(box.top).toBeGreaterThanOrEqual(0);
				expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
			}
			expect(window.scrollY).toBeGreaterThan(0);
		} finally {
			window.scrollTo({ top: 0, behavior: 'instant' });
			await screen.rerender({ loading: false });
		}
	});

	it('never shows for a note that arrives before the delay, nor says anything', async () => {
		liveRegionReady();
		const screen = await render(NoteLoading, { loading: true, children });
		wait(NOTE_LOADING_DELAY - 50);
		await screen.rerender({ loading: false });
		flushSync();
		wait(NOTE_LOADING_DELAY * 2);
		expect(live.text).toBe('');
		expect(loader()).toBeNull();
		expect(busy()?.getAttribute('aria-busy')).toBe('false');
		expect(body()?.closest('[inert]')).toBeNull();
	});

	it('goes away and frees the region once the note is there', async () => {
		const screen = await render(NoteLoading, { loading: true, children });
		wait(NOTE_LOADING_DELAY);
		expect(loader()).not.toBeNull();
		await screen.rerender({ loading: false });
		flushSync();
		expect(loader()).toBeNull();
		expect(busy()?.getAttribute('aria-busy')).toBe('false');
		expect(body()?.closest('[inert]')).toBeNull();
		expect(body() && getComputedStyle(body()!).visibility).toBe('visible');
	});

	it('tells screen readers through the live region when it shows', async () => {
		liveRegionReady();
		await render(NoteLoading, { loading: true, children });
		wait(NOTE_LOADING_DELAY - 1);
		expect(live.text).toBe('');
		// The region empties first and takes the text 100 ms later.
		wait(1);
		expect(live.text).toBe('');
		wait(100);
		expect(live.text).toBe('Loading the note…');
	});

	it('says nothing for a note that arrives while the text is about to be read out', async () => {
		liveRegionReady();
		const screen = await render(NoteLoading, { loading: true, children });
		// The loading state shows, and its text waits 100 ms in the live region.
		wait(NOTE_LOADING_DELAY + 50);
		expect(loader()).not.toBeNull();
		expect(live.text).toBe('');
		await screen.rerender({ loading: false });
		flushSync();
		wait(200);
		expect(live.text).toBe('');
		expect(loader()).toBeNull();
	});

	it('takes the text out of the live region when the note arrives after it was read out', async () => {
		liveRegionReady();
		const screen = await render(NoteLoading, { loading: true, children });
		wait(NOTE_LOADING_DELAY + 100);
		expect(live.text).toBe('Loading the note…');
		await screen.rerender({ loading: false });
		flushSync();
		expect(live.text).toBe('');
	});

	it('leaves another message of the live region alone', async () => {
		liveRegionReady();
		const screen = await render(NoteLoading, { loading: true, children });
		announce('Saved');
		wait(100);
		expect(live.text).toBe('Saved');
		await screen.rerender({ loading: false });
		flushSync();
		expect(live.text).toBe('Saved');
		clearAnnouncement('Saved');
	});

	it('moves the focus to the named loading state when the note it was in is hidden, and the live region stays quiet', async () => {
		liveRegionReady();
		const screen = await render(NoteLoading, { loading: true, children: withButton });
		const button = document.querySelector<HTMLElement>('[data-testid="note-button"]')!;
		button.focus();
		expect(document.activeElement).toBe(button);
		wait(NOTE_LOADING_DELAY);
		await tick();
		expect(document.activeElement).toBe(loader());
		expect(loader()?.getAttribute('tabindex')).toBe('-1');
		expect(loader()?.getAttribute('aria-label')).toBe('Loading the note…');
		// The focus move says the line, so the live region does not say it a second time.
		wait(300);
		expect(live.text).toBe('');
		await screen.rerender({ loading: false });
	});

	it('leaves the focus where it is when it is outside the note', async () => {
		const outside = document.body.appendChild(document.createElement('button'));
		try {
			await render(NoteLoading, { loading: true, children: withButton });
			outside.focus();
			wait(NOTE_LOADING_DELAY);
			await tick();
			expect(loader()).not.toBeNull();
			expect(document.activeElement).toBe(outside);
		} finally {
			outside.remove();
		}
	});

	it('draws the logo in a loop, and stands it still with reduced motion', async () => {
		vi.useRealTimers();
		try {
			await setMotion('no-preference');
			await render(NoteLoading, { loading: true, delay: 0, children });
			await vi.waitFor(() => expect(loader()).not.toBeNull());
			const paths = [...(loader()?.querySelectorAll('path') ?? [])];
			expect(paths).toHaveLength(2);
			for (const path of paths) {
				expect(getComputedStyle(path).animationName).not.toBe('none');
				expect(getComputedStyle(path).animationIterationCount).toBe('infinite');
			}

			await setMotion('reduce');
			for (const path of paths) {
				const style = getComputedStyle(path);
				expect(style.animationName).toBe('none');
				// Drawn whole.
				expect(style.strokeDashoffset).toBe('0px');
			}
		} finally {
			await cdp().send('Emulation.setEmulatedMedia', { features: [] });
		}
	});
});
