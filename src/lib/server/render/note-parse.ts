import { createHash } from 'node:crypto';
import { noteNameFromPath, type NoteAnalysis } from '#lib/markdown/extract.ts';
import {
	PAGE_META_VERSION,
	pageMetaOf,
	type NoteParse,
	type PageMeta
} from '#lib/markdown/page-meta.ts';
import { logger } from '#lib/server/logger.ts';
import type { RenderJob, RenderResult } from './jobs.ts';
import {
	logPlainNote,
	noteLogId,
	plainNoteHtml,
	RenderBudget,
	renderInWorker,
	TIMED_OUT_BEFORE,
	workerPool
} from './note-render.ts';
import { isRenderError, RenderSuperseded, type Priority } from './pool.ts';
import { ranOutOfTimeRecently, rememberTimeout } from './timeouts.ts';

/**
 * Notes are parsed in worker threads too (decision 0138): the parse that reads a note's front
 * matter, title, tags, links and headings, and the plain text a search excerpt reads (decision
 * 0148). micromark and the YAML parser take seconds on some notes of 250 KB, and a note anyone
 * can write must never hold up the server for other people. Parses share the render's workers
 * (`workerPool`); the queue takes turns between people, and within a round serves writes
 * first, then reads, then the background job (`RenderPool`).
 */
export const parseLimits = {
	/** Worker time per parse; past it, or when it throws, the caller does without it. */
	timeLimitMs: 15_000,
	/**
	 * How long a job waits for a free worker. A write waits longest; when it still finds none,
	 * its note's metadata stays pending until the background job parses it.
	 */
	maxWaitMs: { write: 30_000, read: 10_000, background: 2_000 } satisfies Record<Priority, number>
};

export interface ParseOptions {
	/** The note's id, or `noteLogId` of its path, for the log line when the parse is cut. */
	logId: string;
	/** Where the parse waits in the queue; `read` by default. */
	priority?: Priority;
	/** The worker time; `parseLimits.timeLimitMs` unless a test needs less. */
	timeLimitMs?: number;
	/** No log line when the parse is cut: the caller writes its own. */
	quiet?: boolean;
	/** The person the parse is for, or every key it counts for (`RunOptions.owner`). */
	owner?: string | readonly string[];
	/** The id of the note it parses, when it is a stored note (`RunOptions.note`). */
	note?: string;
	/** One queued parse per key: one of a higher version replaces it (`RunOptions.latest`). */
	latest?: { key: string; version: number };
	/** How long the parse waits for a free worker; by priority (`maxWaitMs`) by default. */
	maxWaitMs?: number;
}

/**
 * A parse's result, or why it was cut: the error's name (`RenderTimeout`, `RenderBusy`,
 * `RenderClosed`, `RenderSuperseded`…).
 */
export type Parsed<T> = { result: T } | { cut: string };

async function parse<J extends RenderJob>(
	job: J,
	options: ParseOptions
): Promise<Parsed<RenderResult<J>>> {
	const priority = options.priority ?? 'read';
	try {
		const { result } = await workerPool().run(job, options.timeLimitMs ?? parseLimits.timeLimitMs, {
			priority,
			maxWaitMs: options.maxWaitMs ?? parseLimits.maxWaitMs[priority],
			owner: options.owner,
			note: options.note,
			latest: options.latest
		});
		return { result };
	} catch (err) {
		if (!isRenderError(err)) throw err;
		const reason = (err as Error).name;
		// A newer parse of the same note took its place: nothing was cut.
		if (!options.quiet && !(err instanceof RenderSuperseded)) {
			logger.warn({ note: options.logId, reason, job: job.kind }, 'note parse cut');
		}
		return { cut: reason };
	}
}

/**
 * `analyzeNote` in a worker, or why it was cut. With `plainText`, the same parse also gives the
 * note's plain text, for a write to store (`analyzeWithPlainText`). With `targets`, the same job
 * also lists the note's link and embed targets for the note page to store (`noteTargetParts`),
 * when the analysis used less than half of the job's time.
 */
export function analyzeParsed(
	content: string,
	path: string,
	options: ParseOptions & { plainText?: boolean; targets?: boolean }
): Promise<Parsed<NoteParse>> {
	const { plainText, targets, ...rest } = options;
	const timeLimitMs = rest.timeLimitMs ?? parseLimits.timeLimitMs;
	return parse(
		{
			kind: 'analyze',
			path,
			content,
			...(plainText ? { plainText } : {}),
			...(targets ? { targets: { timeLimitMs } } : {})
		},
		{ ...rest, timeLimitMs }
	);
}

/** `analyzeNote` in a worker; null when the parse was cut. */
export async function analyzeInWorker(
	content: string,
	path: string,
	options: ParseOptions
): Promise<NoteAnalysis | null> {
	const parsed = await analyzeParsed(content, path, options);
	return 'result' in parsed ? parsed.result : null;
}

/** What a write stores beside a note's text. */
export interface NoteMeta {
	frontmatter: Record<string, unknown>;
	tags: string[];
	/** Wikilink targets as written, each once. */
	links: string[];
	/** What the note page shows (decision 0146). */
	pageMeta: PageMeta;
}

/** U+FFFD, the character that takes the place of one the database cannot store. */
const REPLACEMENT = String.fromCharCode(0xfffd);
const UNSTORABLE = String.fromCharCode(0);

/**
 * `value` with each character the database cannot store replaced by U+FFFD, in a string, a
 * key or an array item: `text` and `jsonb` hold no such character, and `jsonb` also rejects a
 * string that is not well formed (a lone surrogate).
 */
export function storable<T>(value: T): T {
	if (typeof value === 'string') {
		const text = value.includes(UNSTORABLE) ? value.replaceAll(UNSTORABLE, REPLACEMENT) : value;
		return text.toWellFormed() as T;
	}
	if (Array.isArray(value)) return value.map(storable) as T;
	if (value !== null && typeof value === 'object') {
		const proto: unknown = Object.getPrototypeOf(value);
		if (proto === Object.prototype || proto === null) {
			return Object.fromEntries(
				Object.entries(value as Record<string, unknown>).map(([key, item]) => [
					storable(key),
					storable(item)
				])
			) as T;
		}
	}
	return value;
}

/**
 * The front matter, tags, link targets and page metadata of the parse of `content`, as a write
 * stores them, with no character the database cannot store.
 */
export function metaOf(analysis: NoteParse, content: string): NoteMeta {
	// The properties are the front matter as text: they come from the storable front matter.
	const frontmatter = storable(analysis.frontmatter);
	return storable({
		frontmatter,
		tags: analysis.tags,
		links: [...new Set(analysis.links.map((l) => l.target))],
		pageMeta: {
			...pageMetaOf({ ...analysis, frontmatter }),
			version: PAGE_META_VERSION,
			text: textHash(content)
		}
	});
}

/**
 * What a note's row holds of its metadata, pending or not, without a parse: the front matter,
 * tags and link targets stored with it now, and the page metadata of its last parse with it
 * (null when there is none of the current version), possibly of an earlier text.
 */
export interface KeptMeta extends Omit<NoteMeta, 'pageMeta'> {
	pageMeta: PageMeta | null;
}

/**
 * The page of a note whose parse the background job gave up on, from what is stored and
 * without a parse (decision 0150). The page metadata of the last parse when it comes from this
 * text; else the description and properties of the stored front matter (the database keeps its
 * keys in its own order), and its title, else the title of the last parse, else the file name.
 * No targets: such a note shows as plain text.
 */
export function keptNoteMeta(kept: KeptMeta, content: string): NoteMeta {
	const { frontmatter, tags, links } = kept;
	const text = textHash(content);
	const fromText = kept.pageMeta?.text === text ? kept.pageMeta : null;
	const shown = fromText ?? pageMetaOf({ frontmatter, tags, links: [], headings: [], title: '' });
	return {
		frontmatter,
		tags,
		links,
		pageMeta: {
			title: shown.title ?? kept.pageMeta?.title ?? null,
			description: shown.description,
			properties: shown.properties,
			targets: null,
			version: PAGE_META_VERSION,
			text
		}
	};
}

/** The hash that ties page metadata to the text it was parsed from (`PageMeta.text`). */
export function textHash(content: string): string {
	return createHash('sha256').update(content).digest('base64url');
}

/**
 * What a note is taken to hold when its parse was cut: no front matter, tags, links or
 * headings, and the file name as its title.
 */
export function cutAnalysis(path: string): NoteAnalysis {
	return { frontmatter: {}, tags: [], links: [], headings: [], title: noteNameFromPath(path) };
}

/**
 * A page of a note's version: its title from the parse, and its HTML from the render worker.
 * A version whose parse is cut would not render in time either, so it shows as plain text at
 * once, with its file name as the title. So does a text that ran out of time for `owner` a
 * moment ago (decision 0145). `note` is the note's id, for the pool (`RunOptions.note`).
 */
export async function versionPage(
	content: string,
	path: string,
	owner: string,
	note?: string
): Promise<{ title: string; html: string }> {
	const logId = noteLogId(path);
	const plain = { title: cutAnalysis(path).title, html: plainNoteHtml(content) };
	if (await ranOutOfTimeRecently(owner, content)) {
		logPlainNote(TIMED_OUT_BEFORE, logId);
		return plain;
	}
	const parsed = await analyzeParsed(content, path, { logId, owner, note });
	if ('cut' in parsed) {
		if (parsed.cut === 'RenderTimeout') await rememberTimeout(owner, content);
		return plain;
	}
	// A budget of its own: the memory was checked above.
	const budget = new RenderBudget(undefined, { person: owner, note });
	return { title: parsed.result.title, html: await renderInWorker(content, { logId, budget }) };
}
