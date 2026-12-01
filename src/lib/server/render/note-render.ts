import { createHash } from 'node:crypto';
import { m } from '#lib/paraglide/messages.js';
import { getLocale, type Locale } from '#lib/paraglide/runtime.js';
import '#lib/markdown/extract.ts';
import '#lib/markdown/plain.ts';
import '#lib/markdown/render.ts';
import { NO_CONTEXT, type NoteContext, type RenderWords } from '#lib/markdown/render-data.ts';
import { rendererWords } from '#lib/markdown/words.ts';
import { logger } from '#lib/server/logger.ts';
import type { RenderJob, RenderResult } from './jobs.ts';
import { RenderPool, RenderTimeout } from './pool.ts';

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

/** The worker time one page has left for its note, over the steps of its render. */
export class RenderBudget {
	#left: number;
	readonly #owner?: string;

	/** `owner` is the person the page is for: one running job per person (`RunOptions`). */
	constructor(ms = RENDER_TIME_LIMIT_MS, owner?: string) {
		this.#left = ms;
		this.#owner = owner;
	}

	async run<J extends RenderJob>(job: J): Promise<RenderResult<J>> {
		if (this.#left <= 0) throw new RenderTimeout('no render time left');
		try {
			const { result, ms } = await workerPool().run(job, this.#left, { owner: this.#owner });
			this.#left -= ms;
			return result;
		} catch (err) {
			if (err instanceof RenderTimeout) this.#left = 0;
			throw err;
		}
	}
}

/** What the logs name a note by: never its path, which is the person's own words. */
export function noteLogId(path: string): string {
	return createHash('sha256').update(path).digest('hex').slice(0, 16);
}

function escapeHtml(text: string): string {
	return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** The note as plain text, its line breaks kept, under a notice that says why. */
export function plainNoteHtml(content: string, locale?: Locale): string {
	const notice = m.notes_render_fallback({}, locale ? { locale } : undefined);
	return (
		`<p class="note-render-fallback" role="note">${escapeHtml(notice)}</p>` +
		`<div class="note-plain">${escapeHtml(content)}</div>`
	);
}

/** Logs, once per page, why a note shows as plain text. */
export function logPlainNote(err: unknown, note: string): void {
	logger.warn(
		{ note, reason: err instanceof Error ? err.name : 'Error' },
		'note shown as plain text'
	);
}

export interface WorkerRenderOptions extends Omit<RenderWords, 'words'> {
	/** The links and embeds, as the page resolved them; none by default. */
	context?: NoteContext;
	/** The language of the page; by default the request's. */
	locale?: Locale;
	/** The note's id, or `noteLogId` of its path, for the log line of a fallback. */
	logId: string;
	/** The page's worker time, when an earlier step already used some. */
	budget?: RenderBudget;
	/** The person the page is for, when no `budget` is given. */
	owner?: string;
}

/**
 * A note's HTML, rendered in a worker. A render that runs out of time or throws gives the
 * note as plain text, never an error.
 */
export async function renderInWorker(
	content: string,
	options: WorkerRenderOptions
): Promise<string> {
	const locale = options.locale ?? getLocale();
	try {
		return await (options.budget ?? new RenderBudget(undefined, options.owner)).run({
			kind: 'render',
			content,
			context: options.context ?? NO_CONTEXT,
			words: {
				title: options.title,
				missingLabel: options.missingLabel,
				words: rendererWords(locale)
			}
		});
	} catch (err) {
		logPlainNote(err, options.logId);
		return plainNoteHtml(content, locale);
	}
}
