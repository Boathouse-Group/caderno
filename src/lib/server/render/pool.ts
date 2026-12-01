import { setFlagsFromString } from 'node:v8';
import { Worker, type ResourceLimits } from 'node:worker_threads';
import type { RenderJob, RenderResult, WorkerMessage } from './jobs.ts';

/**
 * The worker's file, next to this one. The build replaces this path with the built worker's,
 * `render-worker.js` at the root of the server output, relative to the chunk this code ends up
 * in (vite.config.ts); in development and tests Node runs the TypeScript file itself.
 */
const WORKER_FILE = './render-worker.ts';

const clearedHeapFlags = new Set<string>();

function clearFlag(flag: string): void {
	if (clearedHeapFlags.has(flag)) return;
	clearedHeapFlags.add(flag);
	setFlagsFromString(`${flag}=0`);
}

/**
 * Clears V8's heap size flags that would override `limits`, once per flag and process. The flags
 * hold for every isolate of the process, set on the command line or in NODE_OPTIONS, and V8
 * prefers them to a worker's `resourceLimits`. V8 reads them only when it creates an isolate, so
 * the main thread keeps the heap they gave it, and the next worker gets the pool's limits.
 *
 * Clearing the flags affects every worker the process starts later, not only the pool's: a
 * worker started without `resourceLimits` gets V8's default heap. The app starts no other worker.
 */
export function clearHeapFlags(limits: ResourceLimits): void {
	const old = Boolean(limits.maxOldGenerationSizeMb);
	const young = Boolean(limits.maxYoungGenerationSizeMb);
	if (old || young) clearFlag('--max-heap-size');
	if (old) clearFlag('--max-old-space-size');
	if (young) clearFlag('--max-semi-space-size');
}

/** A job that ran out of time: its worker was stopped. */
export class RenderTimeout extends Error {
	name = 'RenderTimeout';
}

/** A job that did not run because its page had spent its worker time before it. */
export class RenderNoTimeLeft extends RenderTimeout {
	name = 'RenderNoTimeLeft';
}

/** A job that threw in the worker, or whose worker died (out of memory, say). */
export class RenderFailed extends Error {
	name = 'RenderFailed';
}

/** A job that waited too long for a free worker. */
export class RenderBusy extends Error {
	name = 'RenderBusy';
}

/** A job the pool did not finish because it closed: it says nothing about the note. */
export class RenderClosed extends Error {
	name = 'RenderClosed';
}

/**
 * A job with a `latest` key that a job of a higher version replaced before it started, or that
 * found one of the same or a higher version waiting.
 */
export class RenderSuperseded extends Error {
	name = 'RenderSuperseded';
}

/** Whether `err` says the render did not finish (time, failure, no free worker, closed…). */
export function isRenderError(err: unknown): boolean {
	return (
		err instanceof RenderTimeout ||
		err instanceof RenderFailed ||
		err instanceof RenderBusy ||
		err instanceof RenderClosed ||
		err instanceof RenderSuperseded
	);
}

/**
 * Who waits for a job, in the order the queue serves them within one round of turns: a write
 * first (what it stores stays), then a page or a tool that reads a note, then a search excerpt,
 * then the background job. Jobs of the same round and priority wait in the order they came.
 */
export const PRIORITIES = ['write', 'read', 'excerpt', 'background'] as const;
export type Priority = (typeof PRIORITIES)[number];

export interface RunOptions {
	/** How long the job may wait for a free worker; by default the pool's `maxWaitMs`. */
	maxWaitMs?: number;
	/** Where it waits in the queue; `read` by default. */
	priority?: Priority;
	/**
	 * The person the job is for, or every key it counts for (the background job's shared key
	 * and the note's last writer). A key has at most one running job: a job waits while any of
	 * its keys has one, and the jobs of other keys go first. Turns go round the keys (see
	 * `RenderPool`). No owner, no such limit.
	 */
	owner?: string | readonly string[];
	/**
	 * The id of the note the job shows or parses. When its turn comes while a job of that note
	 * runs, the job gives way to the jobs of other notes queued before it, so one note does not
	 * take a second worker from people who waited longer. It takes no turns, never makes a worker
	 * wait idle and waits only for jobs queued before it.
	 */
	note?: string;
	/**
	 * At most one job with this key waits in the queue: one with a higher version takes the
	 * place of the waiting one in the line, and the waiting one fails with `RenderSuperseded`. A
	 * job whose version is not higher than the waiting one's fails with `RenderSuperseded` at
	 * once. A running job is not touched.
	 */
	latest?: { key: string; version: number };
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
	/** The keys it counts for, each once. */
	owners: string[];
	note?: string;
	/** Its place in the line: the order it came in, or the place of the job it replaced. */
	seq: number;
	latest?: { key: string; version: number };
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
 * A few workers and a queue that takes turns between people. A job runs on a free worker with a
 * time limit that starts when the worker takes it; past the limit the worker is stopped and
 * replaced, and the job fails with `RenderTimeout`. One slow job holds one worker, so the others
 * keep serving.
 *
 * A key (a person) has at most one running job; its next job waits and never holds up other
 * keys. The queue serves in rounds: each started job puts its keys in the current round, or in
 * the round after their last one, whichever is later, and a free worker takes the job of the
 * earliest round, then of the highest priority, then the one that came first. So each waiting
 * person gets one job per round, and a person who just had one goes behind everyone who waits.
 * A job of several keys is in the latest round of any of them. A background job leaves one
 * worker free: with one worker, it never starts.
 *
 * A job's note (`RunOptions.note`) is not a key: it has no round and holds no job back for
 * good. When a job's turn comes while a job of its note runs, it gives way only to the jobs of
 * other notes that were queued before it: a later job starts ahead of it only when the rounds
 * and priorities put it first.
 */
export class RenderPool {
	#slots: Slot[] = [];
	#queue: Queued[] = [];
	#nextId = 0;
	#nextSeq = 0;
	/** The round of the last job started. */
	#round = 0;
	/** The round of each key's last started job, for the keys at or past `#round`. */
	#turns = new Map<string, number>();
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
		if (this.#closed) return Promise.reject(new RenderClosed('the render pool is closed'));
		return new Promise((resolve, reject) => {
			const owner = options.owner;
			const queued: Queued = {
				job,
				timeoutMs,
				rank: PRIORITIES.indexOf(options.priority ?? 'read'),
				owners:
					owner === undefined ? [] : [...new Set(typeof owner === 'string' ? [owner] : owner)],
				note: options.note,
				seq: this.#nextSeq++,
				latest: options.latest,
				resolve: resolve as Queued['resolve'],
				reject
			};
			const latest = queued.latest;
			const older =
				latest === undefined
					? -1
					: this.#queue.findIndex((other) => other.latest?.key === latest.key);
			if (latest && older !== -1) {
				if ((this.#queue[older].latest?.version ?? 0) >= latest.version) {
					reject(new RenderSuperseded('a newer job is waiting in its place'));
					return;
				}
				const [replaced] = this.#queue.splice(older, 1);
				clearTimeout(replaced.wait);
				queued.seq = replaced.seq;
				replaced.reject(new RenderSuperseded('a newer job took its place'));
			}
			queued.wait = setTimeout(() => {
				const at = this.#queue.indexOf(queued);
				if (at === -1) return;
				this.#queue.splice(at, 1);
				reject(new RenderBusy('no render worker was free in time'));
			}, options.maxWaitMs ?? this.#options.maxWaitMs);
			this.#queue.push(queued);
			this.#fill();
			this.#dispatch();
		});
	}

	/** Stops every worker; running and waiting jobs fail with `RenderClosed`. */
	async close(): Promise<void> {
		this.#closed = true;
		for (const queued of this.#queue.splice(0)) {
			clearTimeout(queued.wait);
			queued.reject(new RenderClosed('the render pool is closed'));
		}
		const slots = this.#slots.splice(0);
		for (const slot of slots) this.#finish(slot, new RenderClosed('the render pool is closed'));
		await Promise.all(slots.map((slot) => slot.worker.terminate()));
	}

	/** Starts workers up to the pool's size, when there is work for them. */
	#fill(): void {
		while (!this.#closed && this.#slots.length < this.#options.size) this.#spawn();
	}

	#spawn(): void {
		clearHeapFlags(this.#options.resourceLimits);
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

	/** The round `owners` would start a job in now. */
	#roundOf(owners: string[]): number {
		let round = this.#round;
		for (const key of owners) {
			const last = this.#turns.get(key);
			if (last !== undefined && last + 1 > round) round = last + 1;
		}
		return round;
	}

	/**
	 * The queued job `slot` starts next, or -1: of the jobs none of whose keys has a job running,
	 * the one of the earliest round, then of the highest priority, then the first to come. When
	 * that job's note has a job running, it gives way to the best job of another note that came
	 * before it, and starts when there is none. A job of the background starts only while
	 * another worker is idle, so it never takes the last free one from the people who wait.
	 */
	#next(slot: Slot): { at: number; round: number } {
		const running = this.#slots.flatMap((s) => (s.running ? [s.running] : []));
		const busy = new Set(running.flatMap((job) => job.owners));
		const notes = new Set(running.flatMap((job) => (job.note === undefined ? [] : [job.note])));
		const spare = this.#slots.some((s) => s !== slot && s.ready && !s.running);
		const background = PRIORITIES.indexOf('background');
		const better = (round: number, q: Queued, than: { at: number; round: number }) => {
			const current = than.at === -1 ? undefined : this.#queue[than.at];
			return (
				!current ||
				round < than.round ||
				(round === than.round &&
					(q.rank < current.rank || (q.rank === current.rank && q.seq < current.seq)))
			);
		};
		const none = { at: -1, round: 0 };
		/** The first job in the order of the rounds, whatever its note. */
		let first = none;
		for (const [at, q] of this.#queue.entries()) {
			if (q.owners.some((key) => busy.has(key))) continue;
			if (q.rank === background && !spare) continue;
			const round = this.#roundOf(q.owners);
			if (better(round, q, first)) first = { at, round };
		}
		const head = first.at === -1 ? undefined : this.#queue[first.at];
		if (!head || head.note === undefined || !notes.has(head.note)) return first;
		// The first job waits for a note with a job running, and gives way to the jobs of other
		// notes that came before it.
		let earlier = none;
		for (const [at, q] of this.#queue.entries()) {
			if (q.seq >= head.seq || (q.note !== undefined && notes.has(q.note))) continue;
			if (q.owners.some((key) => busy.has(key))) continue;
			if (q.rank === background && !spare) continue;
			const round = this.#roundOf(q.owners);
			if (better(round, q, earlier)) earlier = { at, round };
		}
		return earlier.at === -1 ? first : earlier;
	}

	/** Puts the keys of a job that starts in `round`, and forgets the keys left behind. */
	#take(owners: string[], round: number): void {
		if (round > this.#round) {
			this.#round = round;
			// A key whose last round is behind the current one starts in the current one anyway.
			for (const [key, last] of this.#turns) if (last < round) this.#turns.delete(key);
		}
		for (const key of owners) this.#turns.set(key, round);
	}

	#dispatch(): void {
		for (const slot of this.#slots) {
			if (!slot.ready || slot.running) continue;
			const { at, round } = this.#next(slot);
			if (at === -1) return;
			const queued = this.#queue.splice(at, 1)[0];
			clearTimeout(queued.wait);
			this.#take(queued.owners, round);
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
