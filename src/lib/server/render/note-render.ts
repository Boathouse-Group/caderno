import { createHash } from 'node:crypto';
import { getLocale, type Locale } from '#lib/paraglide/runtime.js';
import { plainNoteHtml } from '#lib/notes/plain-note.ts';
import '#lib/markdown/extract.ts';
import '#lib/markdown/plain.ts';
import '#lib/markdown/render.ts';
import { NO_CONTEXT, type NoteContext, type RenderWords } from '#lib/markdown/render-data.ts';
import { rendererWords } from '#lib/markdown/words.ts';
import { logger } from '#lib/server/logger.ts';
import type { RenderJob, RenderResult } from './jobs.ts';
import { RenderBusy, RenderNoTimeLeft, RenderPool, RenderTimeout } from './pool.ts';
import {
	ranOutOfTime,
	ranOutOfTimeAmong,
	ranOutOfTimeRecently,
	rememberTimeout
} from './timeouts.ts';

/**
 * Notes render in worker threads (decision 0135): a note anyone can write must never hold up
 * the server for other people, whatever part of the renderer it makes slow. A page has
 * `RENDER_TIME_LIMIT_MS` of worker time for its note; past it, or when the render throws, the
 * page shows the note as plain text under a notice.
 */
export const RENDER_TIME_LIMIT_MS = 15_000;

/**
 * Two workers for renders and parses together (decision 0138): one note that runs out of time
 * holds one of them, never every page. Both busy on dense notes of 250 KB take about 0.9 GB
 * beside the main process, which must stay within the deployment's memory limit.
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
 * This module imports the markdown modules the worker runs and never calls them, so that in
 * development a change to them loads this module again; the new copy stops the workers of the
 * previous one, which run the old code, and the next job starts new ones.
 */
void (globalThis as WithPool)[POOL]?.close();
(globalThis as WithPool)[POOL] = undefined;

/** The server's one pool for renders and parses, started at the first job. */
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
 * The worker time one page has left for its note, over the steps of its render. A job that
 * runs out of its time is remembered for the page's person (`timeouts.ts`) only when it read
 * one text and that text had the page's whole time: no job of another text, or of several
 * texts, used any of it before.
 */
export class RenderBudget {
	#left: number;
	/** The person the page is for, whose time-outs are remembered. */
	readonly person?: string;
	readonly #note?: string;
	/** When the page stops waiting for a free worker, on `performance.now()`; none by default. */
	readonly #deadline?: number;
	/** The one text the jobs so far read, or null once a job of another text or of several ran. */
	#spentOn: string | null | undefined;

	/**
	 * `person` is who the page is for (one running job per person), `note` the id of the note it
	 * shows (`RunOptions`) and `waitMs` how long all its jobs together wait for a free worker;
	 * by default each waits as long as the pool allows.
	 */
	constructor(
		ms = RENDER_TIME_LIMIT_MS,
		page: { person?: string; note?: string; waitMs?: number } = {}
	) {
		this.#left = ms;
		this.person = page.person;
		this.#note = page.note;
		if (page.waitMs !== undefined) this.#deadline = performance.now() + page.waitMs;
	}

	/** Runs `job` within the time left. `text` is the one text it reads, when it reads one. */
	async run<J extends RenderJob>(job: J, text?: string): Promise<RenderResult<J>> {
		if (this.#left <= 0) throw new RenderNoTimeLeft('no render time left');
		const whole = text !== undefined && (this.#spentOn === undefined || this.#spentOn === text);
		this.#spentOn = whole ? text : null;
		try {
			const { result, ms } = await workerPool().run(job, this.#left, {
				owner: this.person,
				note: this.#note,
				...(this.#deadline === undefined
					? {}
					: { maxWaitMs: Math.max(0, this.#deadline - performance.now()) })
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

/** What the logs name a note by: never its path, which is the person's own words. */
export function noteLogId(path: string): string {
	return createHash('sha256').update(path).digest('hex').slice(0, 16);
}

export { plainNoteHtml };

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

export interface WorkerRenderOptions extends Omit<RenderWords, 'words'> {
	/** The links and embeds, as the page resolved them; none by default. */
	context?: NoteContext;
	/** The language of the page; by default the request's. */
	locale?: Locale;
	/** The note's id, or `noteLogId` of its path, for the log line of a fallback. */
	logId: string;
	/**
	 * The page's worker time, when an earlier step already used some or other texts share it.
	 * The page then checks the time-outs it remembers itself.
	 */
	budget?: RenderBudget;
	/** The person the page is for, when no `budget` is given. */
	owner?: string;
	/** The id of the note it shows, when no `budget` is given (`RunOptions.note`). */
	note?: string;
}

/** Whether a render with `context` reads the text of a note other than the one it shows. */
export function readsOtherNotes(context: NoteContext | undefined): boolean {
	for (const [path, note] of context?.notes ?? []) {
		if (path !== context?.path && note !== null) return true;
	}
	return false;
}

/** The HTML of `content` within `budget`, or the error that cut its render. */
async function renderWithin(
	content: string,
	options: WorkerRenderOptions,
	budget: RenderBudget,
	locale: Locale
): Promise<{ html: string } | { cut: unknown }> {
	try {
		const html = await budget.run(
			{
				kind: 'render',
				content,
				context: options.context ?? NO_CONTEXT,
				words: {
					title: options.title,
					missingLabel: options.missingLabel,
					words: rendererWords(locale)
				}
			},
			// A time-out with embedded notes says nothing about this text alone.
			readsOtherNotes(options.context) ? undefined : content
		);
		return { html };
	} catch (err) {
		return { cut: err };
	}
}

/**
 * A note's HTML, rendered in a worker. A render that runs out of time or throws gives the
 * note as plain text, never an error. A text that ran out of time for the page's person is
 * remembered for a few minutes (`RenderBudget`), and without a `budget` such a text shows as
 * plain text at once.
 */
export async function renderInWorker(
	content: string,
	options: WorkerRenderOptions
): Promise<string> {
	const locale = options.locale ?? getLocale();
	const budget =
		options.budget ?? new RenderBudget(undefined, { person: options.owner, note: options.note });
	const person = budget.person;
	if (!options.budget && person !== undefined && (await ranOutOfTimeRecently(person, content))) {
		logPlainNote(TIMED_OUT_BEFORE, options.logId);
		return plainNoteHtml(content, locale);
	}
	const rendered = await renderWithin(content, options, budget, locale);
	if ('html' in rendered) return rendered.html;
	logPlainNote(rendered.cut, options.logId);
	return plainNoteHtml(content, locale);
}

/**
 * The HTML of several texts of one page (a team's skills), rendered one after another within
 * one time limit for all of them, so the page holds one worker for at most that long whatever
 * the number of texts, and with one deadline for the wait for a free worker, shared by all the
 * jobs. Past the limit the rest show as plain text, and so do all the rest when no worker was
 * free in time. A text that ran out of time for `owner` a moment ago shows as plain text at
 * once.
 */
export async function renderAllInWorker(
	texts: { content: string; logId: string }[],
	options: { owner: string; locale?: Locale; timeLimitMs?: number; maxWaitMs?: number }
): Promise<string[]> {
	const locale = options.locale ?? getLocale();
	const budget = new RenderBudget(options.timeLimitMs, {
		person: options.owner,
		waitMs: options.maxWaitMs ?? MAX_WAIT_MS
	});
	const timedOut = await ranOutOfTimeAmong(
		options.owner,
		texts.map((text) => text.content)
	);
	let busy: RenderBusy | undefined;
	const html: string[] = [];
	for (const [index, { content, logId }] of texts.entries()) {
		let rendered: { html: string } | { cut: unknown };
		if (timedOut[index]) rendered = { cut: TIMED_OUT_BEFORE };
		else if (busy) rendered = { cut: busy };
		else rendered = await renderWithin(content, { logId }, budget, locale);
		if ('html' in rendered) {
			html.push(rendered.html);
			continue;
		}
		if (rendered.cut instanceof RenderBusy) busy = rendered.cut;
		logPlainNote(rendered.cut, logId);
		html.push(plainNoteHtml(content, locale));
	}
	return html;
}
