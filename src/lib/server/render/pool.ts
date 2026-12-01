import { Worker, type ResourceLimits } from 'node:worker_threads';
import type { RenderJob, RenderResult, WorkerMessage } from './jobs.ts';

/**
 * The worker's file, next to this one. The build replaces this path with the built worker's,
 * `render-worker.js` at the root of the server output, relative to the chunk this code ends up
 * in (vite.config.ts); in development and tests Node runs the TypeScript file itself.
 */
const WORKER_FILE = './render-worker.ts';

/** A job that ran out of time: its worker was stopped. */
export class RenderTimeout extends Error {
	name = 'RenderTimeout';
}

/** A job that threw in the worker, or whose worker died (out of memory, say). */
export class RenderFailed extends Error {
	name = 'RenderFailed';
}

/** A job that waited too long for a free worker. */
export class RenderBusy extends Error {
	name = 'RenderBusy';
}

/** Whether `err` says the render did not finish (time, failure, no free worker). */
export function isRenderError(err: unknown): boolean {
	return err instanceof RenderTimeout || err instanceof RenderFailed || err instanceof RenderBusy;
}

export interface PoolOptions {
	/** How many workers render at once. */
	size: number;
	/** Memory per worker. */
	resourceLimits: ResourceLimits;
	/** How long a job may wait for a free worker before it gives up. */
	maxWaitMs: number;
	/** The worker's file; by default the render worker. */
	file?: URL;
}

interface Queued {
	job: RenderJob;
	timeoutMs: number;
	resolve: (value: { result: unknown; ms: number }) => void;
	reject: (err: Error) => void;
	wait?: ReturnType<typeof setTimeout>;
}

interface Running extends Queued {
	id: number;
	started: number;
	timer: ReturnType<typeof setTimeout>;
}

interface Slot {
	worker: Worker;
	ready: boolean;
	running?: Running;
}

/**
 * A few workers and a queue. A job runs on a free worker with a time limit that starts when
 * the worker takes it; past the limit the worker is stopped and replaced, and the job fails
 * with `RenderTimeout`. One slow job holds one worker, so the others keep serving.
 */
export class RenderPool {
	#slots: Slot[] = [];
	#queue: Queued[] = [];
	#nextId = 0;
	#closed = false;
	readonly #options: PoolOptions;

	constructor(options: PoolOptions) {
		this.#options = options;
	}

	/** Runs `job` within `timeoutMs` of worker time; resolves with its result and that time. */
	run<J extends RenderJob>(
		job: J,
		timeoutMs: number
	): Promise<{ result: RenderResult<J>; ms: number }> {
		if (this.#closed) return Promise.reject(new RenderFailed('the render pool is closed'));
		return new Promise((resolve, reject) => {
			const queued: Queued = {
				job,
				timeoutMs,
				resolve: resolve as Queued['resolve'],
				reject
			};
			queued.wait = setTimeout(() => {
				const at = this.#queue.indexOf(queued);
				if (at === -1) return;
				this.#queue.splice(at, 1);
				reject(new RenderBusy('no render worker was free in time'));
			}, this.#options.maxWaitMs);
			this.#queue.push(queued);
			this.#fill();
			this.#dispatch();
		});
	}

	/** Stops every worker; jobs still waiting fail. */
	async close(): Promise<void> {
		this.#closed = true;
		for (const queued of this.#queue.splice(0)) {
			clearTimeout(queued.wait);
			queued.reject(new RenderFailed('the render pool is closed'));
		}
		const slots = this.#slots.splice(0);
		for (const slot of slots) this.#finish(slot, new RenderFailed('the render pool is closed'));
		await Promise.all(slots.map((slot) => slot.worker.terminate()));
	}

	/** Starts workers up to the pool's size, when there is work for them. */
	#fill(): void {
		while (!this.#closed && this.#slots.length < this.#options.size) this.#spawn();
	}

	#spawn(): void {
		const worker = new Worker(this.#options.file ?? new URL(WORKER_FILE, import.meta.url), {
			resourceLimits: this.#options.resourceLimits,
			// It needs none of the server's settings or secrets.
			env: {}
		});
		// An idle worker never keeps the process alive.
		worker.unref();
		const slot: Slot = { worker, ready: false };
		this.#slots.push(slot);
		worker.on('message', (message: WorkerMessage) => {
			if ('ready' in message) {
				slot.ready = true;
				this.#dispatch();
				return;
			}
			const running = slot.running;
			if (!running || running.id !== message.id) return;
			if (message.ok) {
				this.#finish(slot, null, message.result);
			} else {
				this.#finish(slot, new RenderFailed(message.error));
			}
			this.#dispatch();
		});
		const fail = (err: Error) => {
			if (!this.#slots.includes(slot)) return;
			// A worker that could not start would fail every job the same way.
			if (!slot.ready && !this.#slots.some((other) => other !== slot && other.ready)) {
				for (const queued of this.#queue.splice(0)) {
					clearTimeout(queued.wait);
					queued.reject(new RenderFailed(err.name));
				}
			}
			this.#replace(slot, new RenderFailed(err.name));
		};
		worker.on('error', fail);
		worker.on('exit', () => fail(new Error('WorkerExit')));
	}

	/** Ends the slot's job, with its result or `error`. */
	#finish(slot: Slot, error: Error | null, result?: unknown): void {
		const running = slot.running;
		if (!running) return;
		slot.running = undefined;
		clearTimeout(running.timer);
		slot.worker.unref();
		if (error) running.reject(error);
		else running.resolve({ result, ms: performance.now() - running.started });
	}

	/** Stops the slot's worker, ends its job with `error` and starts another when work waits. */
	#replace(slot: Slot, error: Error): void {
		this.#slots.splice(this.#slots.indexOf(slot), 1);
		this.#finish(slot, error);
		void slot.worker.terminate();
		if (this.#queue.length > 0) this.#fill();
	}

	#dispatch(): void {
		for (const slot of this.#slots) {
			if (!slot.ready || slot.running || this.#queue.length === 0) continue;
			const queued = this.#queue.shift() as Queued;
			clearTimeout(queued.wait);
			const id = ++this.#nextId;
			const running: Running = {
				...queued,
				id,
				started: performance.now(),
				timer: setTimeout(
					() => this.#replace(slot, new RenderTimeout('the render took too long')),
					Math.max(0, queued.timeoutMs)
				)
			};
			slot.running = running;
			// A worker at work keeps the process alive until its answer or its time limit.
			slot.worker.ref();
			slot.worker.postMessage({ id, job: queued.job });
		}
	}
}
