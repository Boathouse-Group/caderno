/**
 * Renders a note in the reader's browser (decision 0149), in a module worker from this origin
 * that one page keeps for its renders. A render past its time limit stops the worker, so a slow
 * note costs only the reader's tab, and the next render starts a new worker.
 */
import type { WorkerJob, WorkerReply } from './messages.ts';
import type { BrowserRenderInput } from './render-job.ts';

export type { BrowserRenderInput } from './render-job.ts';

/**
 * `rendered` with the HTML; `timed-out` past the time limit; `failed` when the render threw, or
 * when the renderer or a part it needs did not load; `aborted` when the caller stopped it.
 */
export type BrowserRenderResult =
	| { status: 'rendered'; html: string }
	| { status: 'timed-out' }
	| { status: 'failed' }
	| { status: 'aborted' };

export interface BrowserRenderOptions {
	/** Time the worker may work on the note: the server's limit by default. */
	timeLimitMs?: number;
	/** Time to load the renderer and the parts the note needs (KaTeX, Prism's languages). */
	loadLimitMs?: number;
	signal?: AbortSignal;
}

/** The server's time limit for a note (`RENDER_TIME_LIMIT_MS`, decision 0135). */
export const BROWSER_TIME_LIMIT_MS = 15_000;
export const BROWSER_LOAD_LIMIT_MS = 30_000;

interface Call {
	input: BrowserRenderInput;
	options: BrowserRenderOptions;
	settle: (result: BrowserRenderResult) => void;
}

let worker: Worker | null = null;
let lastId = 0;
/** The calls that wait for their turn. */
const waiting: Call[] = [];
/** Stops the job that runs, as `aborted`; null when none runs. */
let stopRunning: (() => void) | null = null;

function startWorker(): Worker {
	return new Worker(new URL('./render.worker.ts', import.meta.url), {
		type: 'module',
		name: 'note-render'
	});
}

/**
 * Stops the worker and the job that runs, which ends as `aborted`. The calls that wait go on
 * with a new worker.
 */
export function stopBrowserRenderer(): void {
	if (stopRunning) {
		stopRunning();
	} else {
		worker?.terminate();
		worker = null;
	}
}

/** Renders `input` after the renders already asked for, one at a time. */
export function renderInBrowser(
	input: BrowserRenderInput,
	options: BrowserRenderOptions = {}
): Promise<BrowserRenderResult> {
	const { signal } = options;
	if (signal?.aborted) return Promise.resolve({ status: 'aborted' });
	return new Promise((resolve) => {
		const call: Call = {
			input,
			options,
			settle: (result) => {
				signal?.removeEventListener('abort', leave);
				resolve(result);
			}
		};
		// A call that is aborted before its turn leaves the queue at once.
		function leave() {
			const at = waiting.indexOf(call);
			if (at < 0) return;
			waiting.splice(at, 1);
			call.settle({ status: 'aborted' });
		}
		signal?.addEventListener('abort', leave);
		waiting.push(call);
		next();
	});
}

/** Starts the first waiting call when no job runs. */
function next(): void {
	if (stopRunning) return;
	const call = waiting.shift();
	if (!call) return;
	void runJob(call.input, call.options)
		.catch((): BrowserRenderResult => {
			// The job threw before it settled: drop its worker and let the queue go on.
			stopRunning = null;
			worker?.terminate();
			worker = null;
			return { status: 'failed' };
		})
		.then((result) => {
			call.settle(result);
			next();
		});
}

function runJob(
	input: BrowserRenderInput,
	{
		timeLimitMs = BROWSER_TIME_LIMIT_MS,
		loadLimitMs = BROWSER_LOAD_LIMIT_MS,
		signal
	}: BrowserRenderOptions
): Promise<BrowserRenderResult> {
	let current: Worker;
	try {
		current = worker ??= startWorker();
	} catch {
		return Promise.resolve({ status: 'failed' });
	}
	const id = ++lastId;
	return new Promise((resolve) => {
		// The worker loads until it says it works; each phase has its own time.
		const left = { loading: loadLimitMs, working: timeLimitMs };
		let phase: keyof typeof left = 'loading';
		let since = performance.now();
		let timer: ReturnType<typeof setTimeout> | undefined;

		const finish = (result: BrowserRenderResult, stop: boolean) => {
			stopRunning = null;
			clearTimeout(timer);
			current.removeEventListener('message', onMessage);
			current.removeEventListener('error', onError);
			current.removeEventListener('messageerror', onError);
			signal?.removeEventListener('abort', onAbort);
			if (stop) {
				current.terminate();
				if (worker === current) worker = null;
			}
			resolve(result);
		};
		const enter = (next: keyof typeof left) => {
			const now = performance.now();
			left[phase] -= now - since;
			since = now;
			phase = next;
			clearTimeout(timer);
			timer = setTimeout(
				() => finish({ status: phase === 'working' ? 'timed-out' : 'failed' }, true),
				Math.max(0, left[phase])
			);
		};
		function onMessage({ data }: MessageEvent<WorkerReply>) {
			if (data.id !== id) return;
			if (data.type === 'working' || data.type === 'loading') enter(data.type);
			else if (data.type === 'rendered') finish({ status: 'rendered', html: data.html }, false);
			else finish({ status: 'failed' }, false);
		}
		// The worker's script did not load, it threw outside a job, or a reply could not be read.
		function onError(event: Event) {
			event.preventDefault();
			finish({ status: 'failed' }, true);
		}
		function onAbort() {
			finish({ status: 'aborted' }, true);
		}

		stopRunning = onAbort;
		current.addEventListener('message', onMessage);
		current.addEventListener('error', onError);
		current.addEventListener('messageerror', onError);
		signal?.addEventListener('abort', onAbort);
		try {
			current.postMessage({ id, input } satisfies WorkerJob);
		} catch {
			// The input could not be copied to the worker.
			finish({ status: 'failed' }, false);
			return;
		}
		enter('loading');
	});
}
