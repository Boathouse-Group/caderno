import { afterEach, describe, expect, it, vi } from 'vitest';
import { commands } from 'vitest/browser';
import { mixedNote } from '../mixed-note.ts';
import { corpus } from './corpus.ts';
import {
	preloadBrowserRenderer,
	renderInBrowser,
	stopBrowserRenderer,
	type BrowserRenderInput
} from './render-in-browser.ts';

declare module 'vitest/browser' {
	interface BrowserCommands {
		/** The server's HTML for a note of the corpus. */
		serverRender: (name: string) => Promise<string>;
	}
}

const WORDS = corpus()[0].words;

function input(content: string): BrowserRenderInput {
	return { content, context: { path: 'Note.md', notes: new Map() }, words: WORDS };
}

afterEach(() => {
	stopBrowserRenderer();
	vi.restoreAllMocks();
});

describe('renderInBrowser', () => {
	it('renders the corpus in a module worker with the same HTML as the server', async () => {
		for (const note of corpus()) {
			const result = await renderInBrowser(note);
			expect(result, note.name).toEqual({
				status: 'rendered',
				html: await commands.serverRender(note.name)
			});
		}
	}, 120_000);

	it('stops the worker past the time limit, then renders with a new one', async () => {
		const terminate = vi.spyOn(Worker.prototype, 'terminate');
		const note = input(mixedNote(200_000));
		await expect(renderInBrowser(note, { timeLimitMs: 1 })).resolves.toEqual({
			status: 'timed-out',
			phase: 'work'
		});
		expect(terminate).toHaveBeenCalledTimes(1);
		await expect(renderInBrowser(input('Fine.'))).resolves.toEqual({
			status: 'rendered',
			html: '<p>Fine.</p>'
		});
	}, 60_000);

	it('stops the worker when the caller aborts a render that runs', async () => {
		const terminate = vi.spyOn(Worker.prototype, 'terminate');
		const controller = new AbortController();
		const result = renderInBrowser(input(mixedNote(200_000)), { signal: controller.signal });
		setTimeout(() => controller.abort(), 0);
		await expect(result).resolves.toEqual({ status: 'aborted' });
		expect(terminate).toHaveBeenCalledTimes(1);
	});

	it('settles the render that runs as aborted when the renderer stops, and the queued ones go on', async () => {
		const running = renderInBrowser(input(mixedNote(200_000)));
		const queued = renderInBrowser(input('Next.'));
		setTimeout(stopBrowserRenderer, 0);
		await expect(running).resolves.toEqual({ status: 'aborted' });
		await expect(queued).resolves.toEqual({ status: 'rendered', html: '<p>Next.</p>' });
	}, 60_000);

	it('lets a call that is aborted in the queue leave at once', async () => {
		const running = renderInBrowser(input(mixedNote(200_000)));
		let runningSettled = false;
		void running.then(() => (runningSettled = true));
		const controller = new AbortController();
		const queued = renderInBrowser(input('Never.'), { signal: controller.signal });
		controller.abort();
		await expect(queued).resolves.toEqual({ status: 'aborted' });
		expect(runningSettled).toBe(false);
		stopBrowserRenderer();
		await expect(running).resolves.toEqual({ status: 'aborted' });
	}, 60_000);

	it('fails the render at once when a reply of the worker cannot be read, and stops the worker', async () => {
		const terminate = vi.spyOn(Worker.prototype, 'terminate');
		vi.spyOn(Worker.prototype, 'postMessage').mockImplementation(function (this: Worker) {
			queueMicrotask(() => this.dispatchEvent(new MessageEvent('messageerror')));
		});
		await expect(renderInBrowser(input('Fine.'))).resolves.toEqual({
			status: 'failed',
			phase: 'load'
		});
		expect(terminate).toHaveBeenCalledTimes(1);
	});

	describe('a render the worker says failed', () => {
		/** The worker answers the job with a failure that names `error`. */
		function failWith(error: unknown) {
			vi.spyOn(Worker.prototype, 'postMessage').mockImplementation(function (
				this: Worker,
				job: { id: number }
			) {
				queueMicrotask(() =>
					this.dispatchEvent(
						new MessageEvent('message', { data: { id: job.id, type: 'failed', error } })
					)
				);
			});
		}

		it('carries the name of the error that threw in the worker, and nothing else', async () => {
			failWith('RangeError');
			await expect(renderInBrowser(input('Fine.'))).resolves.toEqual({
				status: 'failed',
				phase: 'work',
				error: 'RangeError'
			});
		});

		it('names no error that is not a plain identifier', async () => {
			failWith('Error: the note says secret things');
			await expect(renderInBrowser(input('Fine.'))).resolves.toEqual({
				status: 'failed',
				phase: 'work',
				error: 'Error'
			});
		});

		it('puts a part that did not load in the load phase, with no error name', async () => {
			failWith('PartNotLoaded');
			await expect(renderInBrowser(input('Fine.'))).resolves.toEqual({
				status: 'failed',
				phase: 'load'
			});
		});
	});

	describe('the title a page asks for', () => {
		/** The worker answers the job with `replies`, in order. */
		function answer(...replies: object[]) {
			vi.spyOn(Worker.prototype, 'postMessage').mockImplementation(function (
				this: Worker,
				job: { id: number }
			) {
				queueMicrotask(() => {
					for (const reply of replies) {
						this.dispatchEvent(new MessageEvent('message', { data: { id: job.id, ...reply } }));
					}
				});
			});
		}
		const text = { ...input('Fine.'), titleOf: 'Note.md' };

		it('comes with the HTML, from the one parse of the render, with the heading left out', async () => {
			await expect(
				renderInBrowser({ ...input('# A title\n\nWords.'), titleOf: 'Note.md' })
			).resolves.toEqual({ status: 'rendered', html: '<p>Words.</p>', title: 'A title' });
		});

		it('stays with a render that fails after the worker read it', async () => {
			answer({ type: 'working' }, { type: 'title', title: 'Plan' }, { type: 'failed', error: 'X' });
			await expect(renderInBrowser(text)).resolves.toEqual({
				status: 'failed',
				phase: 'work',
				error: 'X',
				title: 'Plan'
			});
		});

		it('stays with a render that runs out of time after the worker read it', async () => {
			answer({ type: 'working' }, { type: 'title', title: 'Plan' });
			await expect(renderInBrowser(text, { timeLimitMs: 50 })).resolves.toEqual({
				status: 'timed-out',
				phase: 'work',
				title: 'Plan'
			});
		});

		it('is left out of a render that ran out of time before the worker read it', async () => {
			answer({ type: 'working' });
			await expect(renderInBrowser(text, { timeLimitMs: 50 })).resolves.toEqual({
				status: 'timed-out',
				phase: 'work'
			});
		});
	});

	it('fails a call whose job throws, and the queue goes on', async () => {
		const add = vi.spyOn(Worker.prototype, 'addEventListener');
		add.mockImplementationOnce(() => {
			throw new Error('listener');
		});
		const first = renderInBrowser(input('First.'));
		const second = renderInBrowser(input('Second.'));
		await expect(first).resolves.toEqual({ status: 'failed', phase: 'load' });
		add.mockRestore();
		await expect(second).resolves.toEqual({ status: 'rendered', html: '<p>Second.</p>' });
	});

	it('starts no render the caller aborted before its turn', async () => {
		const controller = new AbortController();
		controller.abort();
		await expect(renderInBrowser(input('Never.'), { signal: controller.signal })).resolves.toEqual({
			status: 'aborted'
		});
	});
});

describe('preloadBrowserRenderer', () => {
	/** Counts the workers the page starts and the jobs they get. */
	function watchWorkers() {
		const RealWorker = window.Worker;
		const seen = { started: 0, jobs: 0 };
		const post = vi.spyOn(RealWorker.prototype, 'postMessage');
		window.Worker = class extends RealWorker {
			constructor(...args: ConstructorParameters<typeof Worker>) {
				super(...args);
				seen.started++;
			}
		};
		return {
			seen: {
				get started() {
					return seen.started;
				},
				get jobs() {
					return post.mock.calls.length;
				}
			},
			restore: () => (window.Worker = RealWorker)
		};
	}

	it('starts the worker with no job, and the first render uses it', async () => {
		const { seen, restore } = watchWorkers();
		try {
			preloadBrowserRenderer();
			preloadBrowserRenderer();
			expect(seen).toEqual({ started: 1, jobs: 0 });
			await expect(renderInBrowser(input('Fine.'))).resolves.toEqual({
				status: 'rendered',
				html: '<p>Fine.</p>'
			});
			expect(seen).toEqual({ started: 1, jobs: 1 });
		} finally {
			restore();
		}
	});

	it('leaves a worker that a render started alone', async () => {
		const { seen, restore } = watchWorkers();
		try {
			const render = renderInBrowser(input('Fine.'));
			preloadBrowserRenderer();
			await render;
			expect(seen.started).toBe(1);
		} finally {
			restore();
		}
	});

	it('is silent when the worker cannot start, and the first render still works', async () => {
		const RealWorker = window.Worker;
		window.Worker = class {
			constructor() {
				throw new Error('no workers');
			}
		} as unknown as typeof Worker;
		try {
			expect(() => preloadBrowserRenderer()).not.toThrow();
		} finally {
			window.Worker = RealWorker;
		}
		await expect(renderInBrowser(input('Fine.'))).resolves.toEqual({
			status: 'rendered',
			html: '<p>Fine.</p>'
		});
	});

	it('drops a worker that fails while no job runs, so the next render starts a new one', async () => {
		const RealWorker = window.Worker;
		const workers: Worker[] = [];
		window.Worker = class extends RealWorker {
			constructor(...args: ConstructorParameters<typeof Worker>) {
				super(...args);
				workers.push(this);
			}
		};
		try {
			preloadBrowserRenderer();
			// What the browser fires when the worker's script did not load.
			workers[0].dispatchEvent(new ErrorEvent('error'));
			await expect(renderInBrowser(input('Fine.'))).resolves.toEqual({
				status: 'rendered',
				html: '<p>Fine.</p>'
			});
			expect(workers).toHaveLength(2);
		} finally {
			window.Worker = RealWorker;
		}
	});
});
