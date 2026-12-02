import { afterEach, describe, expect, it, vi } from 'vitest';
import { commands } from 'vitest/browser';
import { mixedNote } from '../mixed-note.ts';
import { corpus } from './corpus.ts';
import {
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
			status: 'timed-out'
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
		await expect(renderInBrowser(input('Fine.'))).resolves.toEqual({ status: 'failed' });
		expect(terminate).toHaveBeenCalledTimes(1);
	});

	it('fails a call whose job throws, and the queue goes on', async () => {
		const add = vi.spyOn(Worker.prototype, 'addEventListener');
		add.mockImplementationOnce(() => {
			throw new Error('listener');
		});
		const first = renderInBrowser(input('First.'));
		const second = renderInBrowser(input('Second.'));
		await expect(first).resolves.toEqual({ status: 'failed' });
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
