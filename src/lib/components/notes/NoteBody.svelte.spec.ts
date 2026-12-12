import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { live, liveRegionReady } from '#lib/components/ui/live.svelte.ts';
import { stopBrowserRenderer } from '#lib/markdown/browser/render-in-browser.ts';
import { corpus } from '#lib/markdown/browser/corpus.ts';
import { mixedNote } from '#lib/markdown/mixed-note.ts';
import { NOTE_ARRIVAL, NoteArrival } from '#lib/notes/arrival.svelte.ts';
import {
	reloadPageIfOutdated,
	reportRenderProblem,
	sizeBucket
} from '#lib/notes/render-problem.ts';
import { m } from '#lib/paraglide/messages.js';
import NoteBody from './NoteBody.svelte';

// The report and the reload after a deploy are the page's side effects: the tests watch them.
vi.mock('#lib/notes/render-problem.ts', { spy: true });

const WORDS = corpus()[0].words;

/** A note's render input, as the server sends it: the note alone, with no links. */
function input() {
	return { context: { path: 'Note.md', notes: new Map() }, words: WORDS };
}

const body = () => document.querySelector<HTMLElement>('[data-testid="note-body"]');
// The browser parses the plain text that waits in the `noscript` element as elements, so the
// notice and the text count only as direct children of the body.
const fallback = () => body()?.querySelector(':scope > .note-render-fallback');
const plainText = () => body()?.querySelector(':scope > .note-plain')?.textContent;

beforeEach(() => {
	vi.mocked(reportRenderProblem).mockReset().mockResolvedValue();
	vi.mocked(reloadPageIfOutdated).mockReset().mockResolvedValue(false);
});

afterEach(() => {
	stopBrowserRenderer();
});

/** The root layout's arrival, as the context a note body finds. */
function withArrival(arrival = new NoteArrival()) {
	return { arrival, context: new Map([[NOTE_ARRIVAL, arrival]]) };
}

/** The render worker gets each job `ms` late, so a render takes at least that long. */
function holdJobs(ms: number) {
	// eslint-disable-next-line @typescript-eslint/unbound-method -- called with its worker as `this`
	const post = Worker.prototype.postMessage;
	return vi.spyOn(Worker.prototype, 'postMessage').mockImplementation(function (
		this: Worker,
		...args: Parameters<Worker['postMessage']>
	) {
		setTimeout(() => post.apply(this, args), ms);
	});
}

const busy = () => document.querySelector('[data-testid="note-loading-content"]');
const loader = () => document.querySelector('[data-testid="note-loading"]');

describe('NoteBody', () => {
	it('shows the plain text only without JavaScript while the note renders, then its HTML', async () => {
		const content = '**Bold** and $x^2$.\n\n```python\nprint(1)\n```';
		await render(NoteBody, { content, render: input(), 'data-testid': 'note-body' });
		// Before the render ends, the plain text sits in a noscript element, which a page with
		// JavaScript does not show.
		expect(body()?.querySelector('noscript')).not.toBeNull();
		await expect
			.poll(() => body()?.querySelector('strong')?.textContent, { timeout: 30_000 })
			.toBe('Bold');
		expect(body()?.querySelector('noscript')).toBeNull();
		expect(body()?.querySelector('math')).not.toBeNull();
		expect(body()?.querySelector('code.language-python .token')).not.toBeNull();
		expect(fallback()).toBeNull();
	});

	it('shows the plain text under the notice when the server sends no render input', async () => {
		const content = 'A <b>note</b> as **written**.';
		await render(NoteBody, { content, render: null, 'data-testid': 'note-body' });
		expect(body()?.querySelector('b')).toBeNull();
		expect(fallback()?.textContent).toBe(m.notes_render_fallback());
		expect(fallback()?.getAttribute('role')).toBe('note');
		expect(plainText()).toBe(content);
	});

	it('shows the plain text under the notice past the time limit', async () => {
		const content = mixedNote(200_000);
		await render(NoteBody, {
			content,
			render: input(),
			limits: { timeLimitMs: 1 },
			'data-testid': 'note-body'
		});
		await expect.poll(() => fallback(), { timeout: 30_000 }).not.toBeNull();
		expect(plainText()).toBe(content);
		expect(body()?.querySelector('noscript')).toBeNull();
	});

	it('shows the plain text under the notice when the renderer does not load in time', async () => {
		await render(NoteBody, {
			content: '**Bold**',
			render: input(),
			limits: { loadLimitMs: 0 },
			'data-testid': 'note-body'
		});
		await expect.poll(() => fallback(), { timeout: 30_000 }).not.toBeNull();
		expect(plainText()).toBe('**Bold**');
		expect(body()?.querySelector('noscript')).toBeNull();
		expect(body()?.querySelector('strong')).toBeNull();
	});

	it('shows its own loading state while it waits without a navigation, past the delay', async () => {
		// Its own size: the tab keeps the HTML of each input it rendered.
		await render(NoteBody, {
			content: mixedNote(150_000),
			render: input(),
			'data-testid': 'note-body'
		});
		const busy = () => document.querySelector('[data-testid="note-loading-content"]');
		expect(busy()?.getAttribute('aria-busy')).toBe('true');
		await expect
			.poll(() => document.querySelector('[data-testid="note-loading"]'), { timeout: 5_000 })
			.not.toBeNull();
		await expect.poll(() => busy()?.getAttribute('aria-busy'), { timeout: 60_000 }).toBe('false');
		expect(document.querySelector('[data-testid="note-loading"]')).toBeNull();
	});

	it('ends its wait when the server sends plain text during the first render', async () => {
		const content = mixedNote(180_000);
		const shown = await render(NoteBody, { content, render: input(), 'data-testid': 'note-body' });
		await shown.rerender({ content, render: null });
		await expect.poll(() => fallback()).not.toBeNull();
		expect(
			document.querySelector('[data-testid="note-loading-content"]')?.getAttribute('aria-busy')
		).toBe('false');
	});

	it('shows at once the HTML of an input it rendered a moment ago', async () => {
		const note = { content: 'Seen **before**', render: input(), 'data-testid': 'note-body' };
		const first = await render(NoteBody, note);
		await expect
			.poll(() => body()?.querySelector('strong')?.textContent, { timeout: 30_000 })
			.toBe('before');
		await first.unmount();
		await render(NoteBody, { ...note, render: input() });
		expect(body()?.querySelector('strong')?.textContent).toBe('before');
		expect(body()?.querySelector('noscript')).toBeNull();
	});

	it('keeps the HTML on screen while a new text renders', async () => {
		const shown = await render(NoteBody, {
			content: 'First **one**',
			render: input(),
			'data-testid': 'note-body'
		});
		await expect
			.poll(() => body()?.querySelector('strong')?.textContent, { timeout: 30_000 })
			.toBe('one');
		await shown.rerender({ content: 'Second **two**', render: input() });
		expect(body()?.querySelector('strong')?.textContent).toBe('one');
		await expect
			.poll(() => body()?.querySelector('strong')?.textContent, { timeout: 30_000 })
			.toBe('two');
	});

	it('keeps its render in flight when the page data reloads with an equal input', async () => {
		const RealWorker = window.Worker;
		let started = 0;
		window.Worker = class extends RealWorker {
			constructor(...args: ConstructorParameters<typeof Worker>) {
				super(...args);
				started++;
			}
		};
		try {
			const content = mixedNote(120_000);
			const shown = await render(NoteBody, {
				content,
				render: input(),
				'data-testid': 'note-body'
			});
			// A favourite or protect form, or `invalidateAll`, gives equal data in new objects.
			await shown.rerender({ content, render: input() });
			await expect.poll(() => body()?.querySelector('noscript'), { timeout: 60_000 }).toBeNull();
			expect(started).toBe(1);
		} finally {
			window.Worker = RealWorker;
		}
	}, 90_000);

	it('shows no loading state of its own while the editor is open', async () => {
		const { arrival, context } = withArrival();
		const shown = await render(NoteBody, {
			props: { content: 'Hidden **body**', render: null, quiet: true, 'data-testid': 'note-body' },
			context
		});
		// A navigation to a note page is on its way: an open body would show the loading state.
		arrival.navigationOn(true);
		await new Promise((done) => setTimeout(done, 600));
		expect(busy()?.getAttribute('aria-busy')).toBe('false');
		expect(loader()).toBeNull();
		await shown.rerender({ quiet: false });
		await expect.poll(() => busy()?.getAttribute('aria-busy')).toBe('true');
		await expect.poll(() => loader()).not.toBeNull();
	});

	it('covers its body from the start of a navigation to a note page, and only the body', async () => {
		const { arrival, context } = withArrival();
		await render(NoteBody, {
			props: { content: 'Seen **already**', render: null, 'data-testid': 'note-body' },
			context
		});
		expect(busy()?.getAttribute('aria-busy')).toBe('false');
		arrival.navigationOn(true);
		await expect.poll(() => busy()?.getAttribute('aria-busy')).toBe('true');
		await expect.poll(() => loader(), { timeout: 2_000 }).not.toBeNull();
		expect(busy()?.hasAttribute('inert')).toBe(true);
		arrival.navigationOn(false);
		await expect.poll(() => loader()).toBeNull();
		expect(busy()?.getAttribute('aria-busy')).toBe('false');
	});

	it('counts the delay of a navigation from its own start, not from the wait of its first render', async () => {
		const { arrival, context } = withArrival();
		await render(NoteBody, {
			props: { content: 'Waited **once**', render: input(), 'data-testid': 'note-body' },
			context
		});
		await expect.poll(() => busy()?.getAttribute('aria-busy'), { timeout: 30_000 }).toBe('false');
		await expect.poll(() => arrival.since).toBeNull();
		// More than the delay has passed since the first wait began.
		await new Promise((done) => setTimeout(done, 400));
		const began = performance.now();
		arrival.navigationOn(true);
		await expect.poll(() => busy()?.getAttribute('aria-busy')).toBe('true');
		// The time it took, and no look at a set moment: a slow runner can miss the moment.
		await expect.poll(() => loader(), { timeout: 1_000, interval: 10 }).not.toBeNull();
		expect(performance.now() - began).toBeGreaterThan(250);
		arrival.navigationOn(false);
	});

	it('does not cover the HTML it came in with during a navigation that is still pending', async () => {
		const { arrival, context } = withArrival();
		const props = { content: 'Seen **twice**', render: input(), 'data-testid': 'note-body' };
		const first = await render(NoteBody, { props, context });
		await expect.poll(() => body()?.querySelector('strong')).not.toBeNull();
		await first.unmount();
		arrival.navigationOn(true);
		await new Promise((done) => setTimeout(done, 400));
		// The new page's body mounts with the HTML the tab kept, before SvelteKit ends the navigation.
		await render(NoteBody, { props, context });
		expect(body()?.querySelector('strong')).not.toBeNull();
		await new Promise((done) => setTimeout(done, 100));
		expect(loader()).toBeNull();
		expect(busy()?.getAttribute('aria-busy')).toBe('false');
		// A later navigation covers it again.
		arrival.navigationOn(false);
		await new Promise((done) => setTimeout(done, 50));
		arrival.navigationOn(true);
		await expect.poll(() => busy()?.getAttribute('aria-busy')).toBe('true');
		arrival.navigationOn(false);
	});

	it('shows at once the loading state of a wait that began before its page', async () => {
		const { arrival, context } = withArrival();
		arrival.navigationOn(true);
		// The wait is older than the delay when the new page puts its note in place.
		await new Promise((done) => setTimeout(done, 400));
		await render(NoteBody, {
			props: { content: mixedNote(140_000), render: input(), 'data-testid': 'note-body' },
			context
		});
		await expect.poll(() => loader(), { timeout: 1_000 }).not.toBeNull();
	});

	it('covers the HTML on screen once the render of a changed text passes the delay', async () => {
		const shown = await render(NoteBody, {
			content: 'Before the **change**',
			render: input(),
			'data-testid': 'note-body'
		});
		await expect
			.poll(() => body()?.querySelector('strong')?.textContent, { timeout: 30_000 })
			.toBe('change');
		expect(busy()?.getAttribute('aria-busy')).toBe('false');
		// A text that takes a while: the worker gets its job a second late.
		const slow = holdJobs(1_000);
		try {
			await shown.rerender({ content: 'After the **edit**', render: input() });
			// The old HTML stays on screen, and nothing covers it before the delay.
			expect(body()?.querySelector('strong')?.textContent).toBe('change');
			expect(loader()).toBeNull();
			await expect.poll(() => loader(), { timeout: 2_000 }).not.toBeNull();
			expect(body()?.querySelector('strong')?.textContent).toBe('change');
			expect(busy()?.getAttribute('aria-busy')).toBe('true');
			expect(busy()?.hasAttribute('inert')).toBe(true);
			await expect.poll(() => loader(), { timeout: 10_000 }).toBeNull();
			expect(busy()?.getAttribute('aria-busy')).toBe('false');
			expect(body()?.querySelector('strong')?.textContent).toBe('edit');
		} finally {
			slow.mockRestore();
		}
	}, 90_000);

	it('puts no loading state over the HTML while a changed text renders within the delay', async () => {
		const shown = await render(NoteBody, {
			content: 'Quick **first**',
			render: input(),
			'data-testid': 'note-body'
		});
		await expect
			.poll(() => body()?.querySelector('strong')?.textContent, { timeout: 30_000 })
			.toBe('first');
		const seen: boolean[] = [];
		const watch = new MutationObserver(() => seen.push(loader() !== null));
		watch.observe(document.body, { childList: true, subtree: true });
		await shown.rerender({ content: 'Quick **second**', render: input() });
		await expect
			.poll(() => body()?.querySelector('strong')?.textContent, { timeout: 5_000 })
			.toBe('second');
		await new Promise((done) => setTimeout(done, 400));
		watch.disconnect();
		expect(seen).not.toContain(true);
		expect(loader()).toBeNull();
	});

	it('shows the plain text at once for an input that failed in this tab', async () => {
		const content = mixedNote(230_000);
		const first = await render(NoteBody, {
			content,
			render: input(),
			limits: { timeLimitMs: 1 },
			'data-testid': 'note-body'
		});
		await expect.poll(() => fallback(), { timeout: 30_000 }).not.toBeNull();
		await first.unmount();
		vi.mocked(reportRenderProblem).mockClear();
		// Back, Forward or a link to the same note: no second wait for the time limit.
		await render(NoteBody, { content, render: input(), 'data-testid': 'note-body' });
		expect(fallback()).not.toBeNull();
		expect(plainText()).toBe(content);
		expect(body()?.querySelector('noscript')).toBeNull();
		expect(loader()).toBeNull();
		expect(reportRenderProblem).not.toHaveBeenCalled();
	}, 90_000);

	it('gives the title the worker read when the render fails, and again for the same input', async () => {
		const post = vi.spyOn(Worker.prototype, 'postMessage').mockImplementation(function (
			this: Worker,
			job: { id: number }
		) {
			queueMicrotask(() => {
				for (const reply of [
					{ type: 'working' },
					{ type: 'title', title: 'Plan B' },
					{ type: 'failed', error: 'RangeError' }
				]) {
					this.dispatchEvent(new MessageEvent('message', { data: { id: job.id, ...reply } }));
				}
			});
		});
		try {
			const titles: string[] = [];
			const props = {
				content: '# Plan B\n\nWords.',
				render: input(),
				titleOf: 'Note.md',
				ontitle: (title: string) => titles.push(title),
				'data-testid': 'note-body'
			};
			const first = await render(NoteBody, props);
			await expect.poll(() => fallback(), { timeout: 30_000 }).not.toBeNull();
			expect(titles).toEqual(['Plan B']);
			await first.unmount();
			// The same input again shows the plain text and the title at once.
			await render(NoteBody, props);
			expect(fallback()).not.toBeNull();
			expect(titles).toEqual(['Plan B', 'Plan B']);
		} finally {
			post.mockRestore();
		}
	});

	it('shows the plain text at once for a text that failed while another one is on screen', async () => {
		const content = mixedNote(240_000);
		const shown = await render(NoteBody, {
			content,
			render: input(),
			limits: { timeLimitMs: 1 },
			'data-testid': 'note-body'
		});
		await expect.poll(() => fallback(), { timeout: 30_000 }).not.toBeNull();
		await shown.rerender({ content: 'Another **text**', render: input(), limits: {} });
		await expect
			.poll(() => body()?.querySelector('strong')?.textContent, { timeout: 30_000 })
			.toBe('text');
		await shown.rerender({ content, render: input() });
		await expect.poll(plainText, { timeout: 1_000 }).toBe(content);
		expect(loader()).toBeNull();
	}, 90_000);

	describe('a part that did not load', () => {
		const loadFails = { loadLimitMs: 0 };

		it('reloads the page when a newer release is deployed, and reports nothing', async () => {
			vi.mocked(reloadPageIfOutdated).mockResolvedValue(true);
			await render(NoteBody, {
				content: '**Deployed**',
				render: input(),
				limits: loadFails,
				'data-testid': 'note-body'
			});
			await expect.poll(() => vi.mocked(reloadPageIfOutdated).mock.calls.length).toBe(1);
			await new Promise((done) => setTimeout(done, 200));
			expect(reportRenderProblem).not.toHaveBeenCalled();
			expect(fallback()).toBeNull();
		});

		it('reports it when no newer release is deployed, and shows the plain text', async () => {
			await render(NoteBody, {
				content: '**Missing**',
				render: input(),
				limits: loadFails,
				'data-testid': 'note-body'
			});
			await expect.poll(() => fallback(), { timeout: 30_000 }).not.toBeNull();
			expect(reportRenderProblem).toHaveBeenCalledTimes(1);
			expect(vi.mocked(reportRenderProblem).mock.calls[0][0]).toMatchObject({
				status: 'failed',
				phase: 'load'
			});
		});

		it('never reloads the page while the editor is open, which would drop its text', async () => {
			vi.mocked(reloadPageIfOutdated).mockResolvedValue(true);
			await render(NoteBody, {
				content: '**Editing**',
				render: input(),
				limits: loadFails,
				quiet: true,
				'data-testid': 'note-body'
			});
			await expect.poll(() => fallback(), { timeout: 30_000 }).not.toBeNull();
			expect(plainText()).toBe('**Editing**');
			expect(reloadPageIfOutdated).not.toHaveBeenCalled();
			expect(reportRenderProblem).toHaveBeenCalledTimes(1);
		});

		it('does not reload when the editor opens while it checks for a newer release', async () => {
			let allowed: (() => boolean) | undefined;
			let answer!: (reloads: boolean) => void;
			vi.mocked(reloadPageIfOutdated).mockImplementation((canReload) => {
				allowed = canReload;
				return new Promise((done) => (answer = done));
			});
			const shown = await render(NoteBody, {
				content: '**Opened**',
				render: input(),
				limits: loadFails,
				'data-testid': 'note-body'
			});
			await expect.poll(() => allowed).toBeDefined();
			expect(allowed?.()).toBe(true);
			await shown.rerender({ quiet: true });
			expect(allowed?.()).toBe(false);
			answer(false);
			await expect.poll(() => fallback(), { timeout: 30_000 }).not.toBeNull();
		});
	});

	it('reads nothing out while the editor is open, however long the note takes', async () => {
		liveRegionReady();
		const { context } = withArrival();
		// The render takes 3 s: the worker gets its job late.
		const slow = holdJobs(3_000);
		try {
			const shown = await render(NoteBody, {
				props: { content: 'Edited **meanwhile**', render: input(), 'data-testid': 'note-body' },
				context
			});
			// The page opens the editor after its note body mounted, as `?edit` does.
			await shown.rerender({ quiet: true });
			const heard: string[] = [];
			for (let at = 0; at < 14; at++) {
				await new Promise((done) => setTimeout(done, 50));
				heard.push(live.text);
			}
			expect(heard).toEqual(heard.map(() => ''));
			expect(loader()).toBeNull();
			await shown.unmount();
		} finally {
			slow.mockRestore();
		}
	});

	describe('the report of a render that did not end with HTML', () => {
		it('goes once per page view, with its status, its phase and a size bucket only', async () => {
			const content = mixedNote(210_000);
			const shown = await render(NoteBody, {
				content,
				render: input(),
				limits: { timeLimitMs: 1 },
				'data-testid': 'note-body'
			});
			// The plain text waits in the `noscript` element until the render ends.
			await expect.poll(() => body()?.querySelector('noscript'), { timeout: 30_000 }).toBeNull();
			expect(reportRenderProblem).toHaveBeenCalledTimes(1);
			const problem = vi.mocked(reportRenderProblem).mock.calls[0][0];
			expect(Object.keys(problem).sort()).toEqual(['phase', 'size', 'status']);
			expect(problem.status).toBe('timed-out');
			expect(problem.size).toBe(sizeBucket(content.length));
			expect(JSON.stringify(problem)).not.toContain('Note.md');

			// A second note that fails in the same page view is not reported again.
			const next = mixedNote(220_000);
			await shown.rerender({ content: next, render: input() });
			await expect.poll(plainText, { timeout: 30_000 }).toBe(next);
			expect(reportRenderProblem).toHaveBeenCalledTimes(1);
		}, 90_000);
	});
});
