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

/**
 * Who waits for a job, in the order the queue serves them: a write first (what it stores
 * stays), then a page or a tool that reads a note, then a search excerpt, then the background
 * job. Jobs of the same priority wait in the order they came.
 */
export const PRIORITIES = ['write', 'read', 'excerpt', 'background'] as const;
export type Priority = (typeof PRIORITIES)[number];

export interface RunOptions {
	/** How long the job may wait for a free worker; by default the pool's `maxWaitMs`. */
	maxWaitMs?: number;
	/** Where it waits in the queue; `read` by default. */
	priority?: Priority;
	/**
	 * The person the job is for. A person has at most one running job: their next job waits,
	 * and other people's jobs behind it go first. No owner, no such limit.
	 */
	owner?: string;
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
	/** The index of its priority in `PRIORITIES`: lower is served first. */
	rank: number;
	owner?: string;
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
 * A few workers and a queue in priority order. A job runs on a free worker with a time limit
 * that starts when the worker takes it; past the limit the worker is stopped and replaced, and
 * the job fails with `RenderTimeout`. One slow job holds one worker, so the others keep serving,
 * and a person with a job running waits for it before the next one starts. A background job
 * leaves one worker free: with one worker, it never starts.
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

	/** How many workers are running now, busy or idle. */
	get workers(): number {
		return this.#slots.length;
	}

	/**
	 * Runs `job` within `timeoutMs` of worker time; resolves with its result and that time. It
	 * waits for a free worker at most `maxWaitMs`, by default the pool's, behind the jobs of a
	 * higher priority.
	 */
	run<J extends RenderJob>(
		job: J,
		timeoutMs: number,
		options: RunOptions = {}
	): Promise<{ result: RenderResult<J>; ms: number }> {
		if (this.#closed) return Promise.reject(new RenderFailed('the render pool is closed'));
		return new Promise((resolve, reject) => {
			const queued: Queued = {
				job,
				timeoutMs,
				rank: PRIORITIES.indexOf(options.priority ?? 'read'),
				owner: options.owner,
				resolve: resolve as Queued['resolve'],
				reject
			};
			queued.wait = setTimeout(() => {
				const at = this.#queue.indexOf(queued);
				if (at === -1) return;
				this.#queue.splice(at, 1);
				reject(new RenderBusy('no render worker was free in time'));
			}, options.maxWaitMs ?? this.#options.maxWaitMs);
			// Ahead of the first job of a lower priority.
			const at = this.#queue.findIndex((other) => other.rank > queued.rank);
			this.#queue.splice(at === -1 ? this.#queue.length : at, 0, queued);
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

	/**
	 * The first queued job `slot` may start, or -1: its owner has no job running, and a job of
	 * the background starts only while another worker is idle, so it never takes the last free
	 * one from the people who wait.
	 */
	#next(slot: Slot): number {
		const busy = new Set(this.#slots.map((s) => s.running?.owner));
		const spare = this.#slots.some((s) => s !== slot && s.ready && !s.running);
		const background = PRIORITIES.indexOf('background');
		return this.#queue.findIndex(
			(q) => (q.owner === undefined || !busy.has(q.owner)) && (q.rank !== background || spare)
		);
	}

	#dispatch(): void {
		for (const slot of this.#slots) {
			if (!slot.ready || slot.running) continue;
			const at = this.#next(slot);
			if (at === -1) return;
			const queued = this.#queue.splice(at, 1)[0];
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
