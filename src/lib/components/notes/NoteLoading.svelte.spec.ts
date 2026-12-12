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
import { NOTE_ARRIVAL, NoteArrival } from '#lib/notes/arrival.svelte.ts';
import { NOTE_LOADING_DELAY } from '#lib/notes/loading.ts';
import NoteLoading from './NoteLoading.svelte';

const LINE = 'Loading the note…';

/** Counts how many times the live region took the line, and stops watching when told. */
function watchLive() {
	const seen: string[] = [];
	const stop = $effect.root(() => {
		$effect(() => {
			seen.push(live.text);
		});
	});
	flushSync();
	return { stop, said: () => seen.filter((text) => text === LINE).length };
}

/** An arrival the way the root layout provides it, as a render context. */
function inArrival() {
	const arrival = new NoteArrival();
	return { arrival, context: new Map([[NOTE_ARRIVAL, arrival]]) };
}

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

/** The same, in steps of 10 ms, so that each change of the live region is seen. */
function run(ms: number) {
	for (let left = ms; left > 0; left -= 10) wait(Math.min(10, left));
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
		// The delay counts from `performance.now()`. On the real clock a part of a millisecond can
		// pass between two reads, and the fake `setTimeout` cuts 299.9 ms down to 299.
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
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
		expect(getComputedStyle(busy()!).opacity).toBe('0');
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

	it('counts the delay from the start of a wait that began before it', async () => {
		await render(NoteLoading, { loading: true, since: performance.now() - 250, children });
		expect(loader()).toBeNull();
		wait(60);
		expect(loader()).not.toBeNull();
	});

	it('shows at once when the wait is older than the delay, and reads the line out', async () => {
		liveRegionReady();
		await render(NoteLoading, { loading: true, since: performance.now() - 1_000, children });
		expect(loader()).not.toBeNull();
		wait(100);
		expect(live.text).toBe('Loading the note…');
	});

	describe('inside a NoteArrival, which holds the line for the wait', () => {
		it('reads it out once for a first load, and takes it back when the note is in place', async () => {
			liveRegionReady();
			const watch = watchLive();
			try {
				const { arrival, context } = inArrival();
				const note = {};
				arrival.wait(note);
				await render(NoteLoading, {
					props: { loading: true, since: arrival.since, children },
					context
				});
				run(NOTE_LOADING_DELAY + 500);
				expect(loader()).not.toBeNull();
				expect(live.text).toBe(LINE);
				expect(watch.said()).toBe(1);
				arrival.placed(note);
				flushSync();
				expect(live.text).toBe('');
			} finally {
				watch.stop();
			}
		});

		it('reads it out once for a navigation whose focus was in the body, by the focus move alone', async () => {
			liveRegionReady();
			const watch = watchLive();
			try {
				const { arrival, context } = inArrival();
				arrival.navigationOn(true);
				const since = arrival.since;
				const first = await render(NoteLoading, {
					props: { loading: true, since, children: withButton },
					context
				});
				document.querySelector<HTMLElement>('[data-testid="note-button"]')!.focus();
				run(NOTE_LOADING_DELAY + 20);
				await tick();
				expect(document.activeElement).toBe(loader());
				// The new page's body takes the wait over.
				await first.unmount();
				flushSync();
				await render(NoteLoading, { props: { loading: true, since, children }, context });
				run(NOTE_LOADING_DELAY + 500);
				expect(loader()).not.toBeNull();
				expect(watch.said()).toBe(0);
				arrival.navigationOn(false);
			} finally {
				watch.stop();
			}
		});

		it('keeps the line of a wait that passes to a new body within 100 ms of it', async () => {
			liveRegionReady();
			const watch = watchLive();
			try {
				const { arrival, context } = inArrival();
				arrival.navigationOn(true);
				const since = arrival.since;
				const first = await render(NoteLoading, {
					props: { loading: true, since, children },
					context
				});
				run(NOTE_LOADING_DELAY + 40);
				expect(loader()).not.toBeNull();
				await first.unmount();
				flushSync();
				await render(NoteLoading, { props: { loading: true, since, children }, context });
				run(NOTE_LOADING_DELAY + 500);
				expect(live.text).toBe(LINE);
				expect(watch.said()).toBe(1);
				arrival.navigationOn(false);
				flushSync();
				expect(live.text).toBe('');
			} finally {
				watch.stop();
			}
		});

		it('says nothing for a wait that ends before the delay', async () => {
			liveRegionReady();
			const watch = watchLive();
			try {
				const { arrival, context } = inArrival();
				arrival.navigationOn(true);
				await render(NoteLoading, {
					props: { loading: true, since: arrival.since, children },
					context
				});
				run(NOTE_LOADING_DELAY - 50);
				arrival.navigationOn(false);
				run(NOTE_LOADING_DELAY * 2);
				expect(watch.said()).toBe(0);
			} finally {
				watch.stop();
			}
		});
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
		expect(getComputedStyle(busy()!).opacity).toBe('1');
	});

	it('hides the waiting note without a property that its elements inherit, so none of them transitions when it shows', async () => {
		vi.useRealTimers();
		try {
			await setMotion('reduce');
			const screen = await render(NoteLoading, { loading: true, delay: 0, children });
			await vi.waitFor(() => expect(loader()).not.toBeNull());
			expect(body()?.closest('[inert]')).not.toBeNull();
			expect(getComputedStyle(busy()!).opacity).toBe('0');
			// An element under the cover has the app's 0.01 ms transition for reduced motion.
			expect(getComputedStyle(body()!).transitionProperty).toBe('all');
			expect(getComputedStyle(body()!).visibility).toBe('visible');

			await screen.rerender({ loading: false });
			flushSync();
			expect(loader()).toBeNull();
			expect(getComputedStyle(busy()!).opacity).toBe('1');
			expect(getComputedStyle(body()!).visibility).toBe('visible');
			expect(region()?.getAnimations({ subtree: true })).toEqual([]);
		} finally {
			await cdp().send('Emulation.setEmulatedMedia', { features: [] });
		}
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
			// The cover itself has no transition, so it cannot fade for a frame.
			expect(getComputedStyle(busy()!).transitionProperty).toBe('none');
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
