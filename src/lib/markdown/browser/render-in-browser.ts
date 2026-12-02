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
 * when the renderer or a part it needs did not load; `aborted` when the caller stopped it. The
 * `phase` says where a render that did not end ended: `load` while the renderer or a part
 * loaded (in time or not), `work` while the worker rendered. A render that threw in the worker
 * has the name of its error (`error`), never its message, which can quote the note. When the
 * input asked for the text's title, every result but `aborted` has it once the worker read it,
 * which comes before the render.
 */
export type BrowserRenderResult =
	| { status: 'rendered'; html: string; title?: string }
	| { status: 'timed-out'; phase: 'work'; title?: string }
	| { status: 'failed'; phase: RenderPhase; error?: string; title?: string }
	| { status: 'aborted' };

export type RenderPhase = 'load' | 'work';

/** The name of the error a worker sends when a part did not load (`PartNotLoaded`). */
const PART_NOT_LOADED = 'PartNotLoaded';

/** What a worker's error name can be: an identifier, as a class has. Anything else is `Error`. */
function errorName(name: unknown): string {
	return typeof name === 'string' && /^[A-Za-z_$][\w$]{0,39}$/.test(name) ? name : 'Error';
}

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
 * Starts the worker with no job, so its script and core chunks are loaded by the time the first
 * note needs them. The heavy parts stay on demand. Does nothing when a worker exists. A worker
 * that fails to start is dropped without a sound, and the first job starts a new one.
 */
export function preloadBrowserRenderer(): void {
	if (worker) return;
	try {
		const started = (worker = startWorker());
		const drop = (event: Event) => {
			// A job that runs has its own listener, which ends the job and the worker.
			if (stopRunning || worker !== started) return;
			event.preventDefault();
			started.terminate();
			worker = null;
		};
		started.addEventListener('error', drop);
		started.addEventListener('messageerror', drop);
	} catch {
		worker = null;
	}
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
			return { status: 'failed', phase: 'load' };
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
		return Promise.resolve({ status: 'failed', phase: 'load' });
	}
	const id = ++lastId;
	return new Promise((resolve) => {
		// The worker loads until it says it works; each phase has its own time.
		const left = { loading: loadLimitMs, working: timeLimitMs };
		let phase: keyof typeof left = 'loading';
		let since = performance.now();
		let timer: ReturnType<typeof setTimeout> | undefined;
		/** The title the worker read, which a job that does not end keeps. */
		let title: string | undefined;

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
			resolve(
				result.status !== 'aborted' && result.title === undefined && title !== undefined
					? { ...result, title }
					: result
			);
		};
		const enter = (next: keyof typeof left) => {
			const now = performance.now();
			left[phase] -= now - since;
			since = now;
			phase = next;
			clearTimeout(timer);
			timer = setTimeout(
				() =>
					finish(
						phase === 'working'
							? { status: 'timed-out', phase: 'work' }
							: { status: 'failed', phase: 'load' },
						true
					),
				Math.max(0, left[phase])
			);
		};
		function onMessage({ data }: MessageEvent<WorkerReply>) {
			if (data.id !== id) return;
			if (data.type === 'working' || data.type === 'loading') enter(data.type);
			else if (data.type === 'title') title = data.title;
			else if (data.type === 'rendered') {
				const { html, title } = data;
				finish({ status: 'rendered', html, ...(title !== undefined && { title }) }, false);
			} else
				finish(
					data.error === PART_NOT_LOADED
						? { status: 'failed', phase: 'load' }
						: { status: 'failed', phase: 'work', error: errorName(data.error) },
					false
				);
		}
		// The worker's script did not load, it threw outside a job, or a reply could not be read.
		function onError(event: Event) {
			event.preventDefault();
			finish({ status: 'failed', phase: phase === 'loading' ? 'load' : 'work' }, true);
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
			finish({ status: 'failed', phase: 'work' }, false);
			return;
		}
		enter('loading');
	});
}
