import '#lib/markdown/extract.ts';
import '#lib/markdown/plain.ts';
import '#lib/markdown/render-core.ts';
import { logger } from '#lib/server/logger.ts';
import type { RenderJob, RenderResult } from './jobs.ts';
import { RenderNoTimeLeft, RenderPool, RenderTimeout } from './pool.ts';
import { ranOutOfTime, rememberTimeout } from './timeouts.ts';

/**
 * The worker time a note page has for the jobs of its note, its parse and its `targets` jobs
 * (decision 0135): a note anyone can write must never hold up the server for other people.
 * Past it, or when a job throws, the page shows the note as plain text under a notice. Pages
 * render their notes in the reader's browser, with the same limit (decisions 0150 and 0151).
 */
export const RENDER_TIME_LIMIT_MS = 15_000;

/**
 * Two workers for the parses and the `targets` jobs together (decision 0138): one note that
 * runs out of time holds one of them, never every page. Both busy on dense notes of 250 KB take
 * about 0.9 GB beside the main process, which must stay within the deployment's memory limit.
 */
export const WORKERS = 2;

/**
 * Memory per worker. 250 KB of dense markdown (36 000 links in a paragraph) needs more than
 * 256 MB and less than 384 MB; a worker past it dies and the note shows as plain text.
 */
export const RESOURCE_LIMITS = { maxOldGenerationSizeMb: 384, maxYoungGenerationSizeMb: 32 };

/** How long a page waits for a free worker before it shows the note as plain text. */
const MAX_WAIT_MS = 10_000;

const POOL = Symbol.for('caderno.renderPool');
type WithPool = typeof globalThis & { [POOL]?: RenderPool };

/*
 * This module imports the markdown modules the worker runs (the parse, the plain text and the
 * renderer's core for the targets, never its math and code engines) and never calls them, so
 * that in development a change to them loads this module again; the new copy stops the workers of the
 * previous one, which run the old code, and the next job starts new ones.
 */
void (globalThis as WithPool)[POOL]?.close();
(globalThis as WithPool)[POOL] = undefined;

/** The server's one pool for parses and `targets` jobs, started at the first job. */
export function workerPool(): RenderPool {
	const global = globalThis as WithPool;
	global[POOL] ??= new RenderPool({
		size: WORKERS,
		resourceLimits: RESOURCE_LIMITS,
		maxWaitMs: MAX_WAIT_MS
	});
	return global[POOL];
}

/**
 * The worker time one page has left for its note, over the jobs it runs. A job that runs out of
 * its time is remembered for the page's person (`timeouts.ts`) only when it read one text and
 * that text had the page's whole time: no job of another text, or of several texts, used any
 * of it before.
 */
export class RenderBudget {
	#left: number;
	/** The person the page is for, whose time-outs are remembered. */
	readonly person?: string;
	readonly #note?: string;
	/** The one text the jobs so far read, or null once a job of another text or of several ran. */
	#spentOn: string | null | undefined;

	/**
	 * `person` is who the page is for (one running job per person) and `note` the id of the
	 * note it shows (`RunOptions`).
	 */
	constructor(ms = RENDER_TIME_LIMIT_MS, page: { person?: string; note?: string } = {}) {
		this.#left = ms;
		this.person = page.person;
		this.#note = page.note;
	}

	/** Runs `job` within the time left. `text` is the one text it reads, when it reads one. */
	async run<J extends RenderJob>(job: J, text?: string): Promise<RenderResult<J>> {
		if (this.#left <= 0) throw new RenderNoTimeLeft('no render time left');
		const whole = text !== undefined && (this.#spentOn === undefined || this.#spentOn === text);
		this.#spentOn = whole ? text : null;
		try {
			const { result, ms } = await workerPool().run(job, this.#left, {
				owner: this.person,
				note: this.#note
			});
			this.#left -= ms;
			return result;
		} catch (err) {
			if (err instanceof RenderTimeout) this.#left = 0;
			if (whole && this.person !== undefined && ranOutOfTime(err)) {
				await rememberTimeout(this.person, text);
			}
			throw err;
		}
	}
}

/**
 * The reason a page logs for a text that ran out of time for the same person a moment ago
 * (`timeouts.ts`): it shows as plain text without a worker.
 */
export const TIMED_OUT_BEFORE = 'RenderTimeoutRemembered';

/**
 * The reason the note page logs for a note whose parse the background job gave up on: the page
 * parses it itself, which ends its pending state when the parse succeeds.
 */
export const PARSE_GAVE_UP = 'ParseGaveUp';

/** Logs, once per page, why a note shows as plain text: an error, or `TIMED_OUT_BEFORE`. */
export function logPlainNote(err: unknown, note: string): void {
	logger.warn(
		{ note, reason: typeof err === 'string' ? err : err instanceof Error ? err.name : 'Error' },
		'note shown as plain text'
	);
}

/** How many notes this process remembers it logged a gave-up parse of. */
export const GAVE_UP_LOGGED_MAX = 1000;

const gaveUpLogged = new Set<string>();

/**
 * Logs that the background job gave up on the parse of `note`, once per note in this process: a
 * note stays in that state until a view parses it, and every view must not log it again.
 */
export function logParseGaveUp(note: string): void {
	if (gaveUpLogged.has(note)) return;
	for (const oldest of gaveUpLogged) {
		if (gaveUpLogged.size < GAVE_UP_LOGGED_MAX) break;
		gaveUpLogged.delete(oldest);
	}
	gaveUpLogged.add(note);
	logger.warn({ note, reason: PARSE_GAVE_UP }, 'note parse given up by the background job');
}
