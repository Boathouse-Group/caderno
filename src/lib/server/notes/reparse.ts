import { and, eq, inArray, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { PAGE_META_VERSION, type NoteParse } from '#lib/markdown/page-meta.ts';
import { db, withAdvisoryLockIfFree } from '#lib/server/db/index.ts';
import { note, noteVersion, operationRun } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import {
	analyzeParsed,
	metaOf,
	storable,
	type ParseOptions,
	type Parsed
} from '#lib/server/render/note-parse.ts';

/**
 * Pending metadata (decision 0138). A write stores a note's text with its metadata marked
 * pending, then parses the text in a worker and stores the front matter, tags, links, page
 * metadata (decision 0146) and plain text (decision 0148) if the note still has that version. A
 * read whose parse succeeds stores the front matter, tags and links the same way, and leaves the
 * note pending for the rest. The background job parses the notes that are still pending, then
 * fills the search words (`fillTextWords`), the plain text and the page metadata of notes stored
 * before those existed.
 */

/** Past this much time in a tick, the job starts no more parses until the next one. */
export const REPARSE_BUDGET_MS = 10_000;

/** The wait before the first retry of a note whose parse was cut again, doubled each time. */
export const REPARSE_BACKOFF_MS = 5 * 60_000;

/** The longest wait between two tries of the same note. */
export const REPARSE_MAX_BACKOFF_MS = 24 * 60 * 60_000;

/** After this many cut parses the job leaves the note pending until its next write. */
export const REPARSE_MAX_ATTEMPTS = 5;

/** The most people one turn of the job serves, one note each. */
const OWNERS_PER_TURN = 50;

/** The session advisory lock (with 0) that one pass of the job holds, in any process. */
export const REPARSE_LOCK_ID = 7_100_405;

/**
 * Runs one pass of the job while this process holds `REPARSE_LOCK_ID`, and answers null at once
 * when another pass runs, in this process or another: two passes at a time would parse the same
 * pending note twice, and one cut parse would count two tries. The lock sits on the dedicated
 * connection of `withAdvisoryLockIfFree`, which the Stripe waits never take, and the pass runs on
 * the normal pool.
 */
export function withReparseLock<T>(pass: () => Promise<T>): Promise<T | null> {
	return withAdvisoryLockIfFree(REPARSE_LOCK_ID, 0, pass);
}

/** How long to wait before the job tries a note again, after `attempts` cut parses. */
export function reparseBackoffMs(attempts: number): number {
	return Math.min(REPARSE_BACKOFF_MS * 2 ** Math.max(0, attempts - 1), REPARSE_MAX_BACKOFF_MS);
}

/** The reason of a parse whose result the database did not take (the job's own, not the pool's). */
const STORE_FAILED = 'StoreFailed';

/**
 * Whether a cut parse counts as a try of the note: it ran out of time or failed, or the database
 * did not take what it found. A parse that found no free worker, met a closed pool or gave its
 * place to a newer one says nothing about the note.
 */
export function countsAsTry(reason: string): boolean {
	return reason === 'RenderTimeout' || reason === 'RenderFailed' || reason === STORE_FAILED;
}

/** The note a parse read: its metadata is stored only if it still has this version. */
export interface ParsedNote {
	id: string;
	version: number;
}

/**
 * Stores the metadata of `analysis` for the note, if it still has the version that was parsed
 * and is still pending; a note written since has its own parse or mark. With `final` (the
 * write's and the job's parse) it stores the page metadata and the plain text too and ends the
 * pending state. Without it (a read's parse, which asks for neither the targets nor the plain
 * text) it stores the front matter, tags and links and leaves the note pending, so the
 * background job adds the rest.
 */
export async function storeParsedMeta(
	row: ParsedNote & { content: string },
	analysis: NoteParse,
	final = true
): Promise<void> {
	const { pageMeta, ...meta } = metaOf(analysis, row.content);
	await db
		.update(note)
		.set(
			final
				? {
						...meta,
						pageMeta,
						plainText: analysis.plainText === undefined ? null : storable(analysis.plainText),
						metaPending: false,
						metaAttempts: 0,
						metaRetryAt: null
					}
				: meta
		)
		.where(and(eq(note.id, row.id), eq(note.version, row.version), eq(note.metaPending, true)));
}

/**
 * Counts a cut parse of the note's version as a try, if the note still has that version and is
 * pending (or is not, for `pending: false`, the fill of its plain text and page metadata): the
 * next try after `reparseBackoffMs`, none after `REPARSE_MAX_ATTEMPTS` (the note then waits for
 * its next write). Answers 0 attempts when the note no longer matches.
 */
export async function countCutParse(
	row: ParsedNote,
	now = new Date(),
	pending = true
): Promise<{ attempts: number; retryAt: Date | null }> {
	// The count goes up in the database, so two cut parses of one version count two tries.
	const same = and(
		eq(note.id, row.id),
		eq(note.version, row.version),
		eq(note.metaPending, pending)
	);
	const [counted] = await db
		.update(note)
		.set({ metaAttempts: sql`${note.metaAttempts} + 1` })
		.where(same)
		.returning({ attempts: note.metaAttempts });
	if (!counted) return { attempts: 0, retryAt: null };
	const { attempts } = counted;
	const retryAt =
		attempts >= REPARSE_MAX_ATTEMPTS ? null : new Date(now.getTime() + reparseBackoffMs(attempts));
	await db
		.update(note)
		.set({ metaRetryAt: retryAt })
		.where(and(same, eq(note.metaAttempts, attempts)));
	return { attempts, retryAt };
}

/**
 * Parses a note's stored text in a worker and, when the parse finishes, stores its metadata
 * with `storeParsedMeta` if the note is pending. The parse names its note to the pool
 * (`RunOptions.note`), so it goes behind other notes' jobs while its note has a job running.
 * Only the write's parse and the background job's parse ask for the link and embed targets of
 * the note page (`targets`, decision 0146) and for the plain text (decision 0148): a read waits
 * for its parse, and the targets cost about one more. The worker lists the targets only when
 * the analysis took less than half of the time limit, and never after a cut parse of this text,
 * so a note too slow for both still gets its front matter, tags and links. A read stores those
 * and leaves the note pending for the job, unless the job has given up on it: then the read's
 * parse ends the wait, with the plain text and without the targets.
 */
export async function parseStored(
	row: ParsedNote & {
		path: string;
		content: string;
		metaPending: boolean;
		metaAttempts?: number;
	},
	options: ParseOptions & { targets?: boolean }
): Promise<Parsed<NoteParse>> {
	const attempts = row.metaAttempts ?? 0;
	const final = row.metaPending && (options.targets === true || attempts >= REPARSE_MAX_ATTEMPTS);
	const parsed = await analyzeParsed(row.content, row.path, {
		...options,
		targets: options.targets === true && attempts === 0,
		note: row.id,
		plainText: final
	});
	if ('result' in parsed && row.metaPending) await storeParsedMeta(row, parsed.result, final);
	return parsed;
}

export interface ReparseResult {
	/** Notes whose metadata the job stored. */
	parsed: number;
	/** Notes whose parse was cut again, now waiting for their next try. */
	cut: number;
}

/**
 * The pool's key shared by every parse of the job: one at a time. Each parse also counts for
 * the note's last writer, so it never runs beside that person's own job.
 */
const BACKGROUND_OWNER = '\0background';

/**
 * The owner whose note the last pass tried last: the next pass starts with the owner after
 * them, so a pass that runs out of time does not hand the same owners the first turn on every
 * tick. Per process; the job runs in one process at a time (`withReparseLock`).
 */
let lastOwner: string | null = null;

/**
 * One pass of the job, as if it were `now`. Each turn takes the oldest due note of each owner
 * (a person's notebook, or a team space), the owners in order of their id from the one after
 * the last owner served (read again every turn, so that a pass with more owners than one turn
 * serves reaches them all before it serves any owner twice), and parses them one after another
 * at the background priority, which
 * starts only while another worker is idle (`RenderPool`). The pass starts no parse after
 * `budgetMs`. A turn serves at most `ownersPerTurn` owners (`OWNERS_PER_TURN` by default). A
 * parse that found no free worker, or met a closed pool, counts no try and ends
 * the pass, and that note's owner counts as served; one cut otherwise counts a try
 * (`countCutParse`).
 */
export async function reparsePendingNotes(
	now = new Date(),
	opts: { budgetMs?: number; ownersPerTurn?: number } = {}
): Promise<ReparseResult> {
	const budgetMs = opts.budgetMs ?? REPARSE_BUDGET_MS;
	const started = performance.now();
	const over = () => performance.now() - started > budgetMs;
	const result: ReparseResult = { parsed: 0, cut: 0 };
	const tried: string[] = [];
	while (!over()) {
		// The owners after the last one served come first, then the others, each in order of id.
		// Read again every turn, so a turn that served some owners hands the next one to the rest.
		const after = lastOwner;
		const order = after === null ? sql`owner_id` : sql`owner_id <= ${after}, owner_id`;
		const skip = tried.length
			? sql`and id not in (${sql.join(
					tried.map((id) => sql`${id}`),
					sql`, `
				)})`
			: sql``;
		const turn = await db.execute<{ id: string; owner_id: string }>(sql`
			select id, owner_id from (
				select distinct on (owner_id) id, owner_id
				from note
				where meta_pending and deleted_at is null
					and meta_attempts < ${REPARSE_MAX_ATTEMPTS}
					and (meta_retry_at is null or meta_retry_at <= ${now.toISOString()}::timestamptz)
					${skip}
				order by owner_id, meta_retry_at asc nulls first, updated_at, id
			) oldest
			order by ${order}
			limit ${opts.ownersPerTurn ?? OWNERS_PER_TURN}`);
		if (turn.length === 0) break;
		tried.push(...turn.map((r) => r.id));
		for (const { id, owner_id } of turn) {
			if (over()) break;
			const goOn = await reparseOne(id, now, result);
			// The owner counts as served even when the pass ends at their note, so the next pass
			// starts with the next owner and one owner whose key is busy cannot hold back the rest.
			lastOwner = owner_id;
			// The workers are busy with people's work, or closing: the pass ends here.
			if (!goOn) return result;
		}
	}
	return result;
}

/** The `operation_run` kind that records that every live note has its plain text. */
export const PLAIN_TEXT_RUN = 'note_plain_text_filled';

/** A note with no page metadata of the current version: none, or one an older parse stored. */
export const pageMetaMissing: SQL = sql`(${note.pageMeta} is null or ${note.pageMeta}->>'version' is distinct from ${String(PAGE_META_VERSION)})`;

/** The `operation_run` kind that records that every live note has its page metadata. */
export const PAGE_META_RUN = `note_page_meta_v${PAGE_META_VERSION}_filled`;

/** The values the fill stores, with the `operation_run` kind that records the end of each. */
const FILL_VALUES = { plainText: PLAIN_TEXT_RUN, pageMeta: PAGE_META_RUN } as const;
type FillValue = keyof typeof FILL_VALUES;

/** How many notes the fill reads ahead at once, in order of id. */
export const FILL_BATCH = 500;

/** The values whose end this process found or recorded: the fill looks for them no more. */
const fillDone = new Set<FillValue>();

/**
 * The fill's place in the table: the last id read, the notes read and not served yet, and the
 * owner whose note it served last. A read of the next batch starts after the cursor, on the
 * primary key, so no turn scans the table for notes without a value. Per process.
 */
const fillRead = {
	cursor: null as string | null,
	queue: [] as { id: string; ownerId: string }[],
	lastOwner: null as string | null
};

export interface FillResult {
	/** Notes whose plain text or page metadata the fill stored. */
	filled: number;
	/** Notes whose parse was cut, each a try. */
	cut: number;
	/** No live note is left without either value, and both ends are recorded. */
	done: boolean;
}

/** Forgets what the fill knows in this process, as a new process would. */
export function resetFill(): void {
	fillDone.clear();
	fillRead.cursor = null;
	fillRead.queue = [];
	fillRead.lastOwner = null;
}

/** The values whose end is not recorded yet, read from `operation_run` until it is. */
async function valuesLeft(): Promise<FillValue[]> {
	const values = Object.keys(FILL_VALUES) as FillValue[];
	const open = values.filter((value) => !fillDone.has(value));
	if (open.length === 0) return [];
	const runs = await db
		.select({ kind: operationRun.kind })
		.from(operationRun)
		.where(
			inArray(
				operationRun.kind,
				open.map((value) => FILL_VALUES[value])
			)
		);
	for (const value of open) {
		if (runs.some((run) => run.kind === FILL_VALUES[value])) fillDone.add(value);
	}
	return open.filter((value) => !fillDone.has(value));
}

/** The live notes that are not pending, lack one of `values`, and have tries left. */
function lacking(values: FillValue[]): SQL {
	return and(
		or(...values.map((value) => (value === 'pageMeta' ? pageMetaMissing : isNull(note[value])))),
		eq(note.metaPending, false),
		isNull(note.deletedAt),
		lt(note.metaAttempts, REPARSE_MAX_ATTEMPTS)
	) as SQL;
}

/** Reads the next batch of notes that are due for the fill, after the cursor; false at the end. */
async function readFillBatch(values: FillValue[], now: Date, size: number): Promise<boolean> {
	const after = fillRead.cursor ? sql`and id > ${fillRead.cursor}::uuid` : sql``;
	const rows = await db.execute<{ id: string; owner_id: string }>(sql`
		select id, owner_id from note
		where ${lacking(values)}
			and (meta_retry_at is null or meta_retry_at <= ${now.toISOString()}::timestamptz)
			${after}
		order by id
		limit ${size}`);
	if (rows.length === 0) {
		fillRead.cursor = null;
		return false;
	}
	fillRead.cursor = rows[rows.length - 1].id;
	fillRead.queue = rows.map((row) => ({ id: row.id, ownerId: row.owner_id }));
	return true;
}

/**
 * Serves the notes of the batch the fill read ahead (`readFillBatch`) in turns between owners:
 * each turn takes the first note of each owner in the batch, the owners in order of id from the
 * one after the owner served last, at most `ownersPerTurn` of them, and runs `one` on them one
 * after another. A note that is not served stays in the batch for the next pass. Answers
 * `empty` at the end of the table, `over` when `over()`, and `stopped` when `one` answered
 * false: it found no free worker or met a closed pool, and that note's owner counts as served.
 */
async function fillInTurns(
	one: (id: string) => Promise<boolean>,
	read: () => Promise<boolean>,
	over: () => boolean,
	ownersPerTurn: number
): Promise<'empty' | 'over' | 'stopped'> {
	while (!over()) {
		if (fillRead.queue.length === 0 && !(await read())) return 'empty';
		const after = fillRead.lastOwner;
		const firsts = new Map<string, { id: string; ownerId: string }>();
		for (const entry of fillRead.queue) {
			if (!firsts.has(entry.ownerId)) firsts.set(entry.ownerId, entry);
		}
		// The owners after the last one served, then the others, each in order of id.
		const rank = (owner: string) => (after !== null && owner <= after ? 1 : 0);
		const owners = [...firsts.keys()].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
		const turn = owners.slice(0, ownersPerTurn).map((owner) => firsts.get(owner)!);
		const taken = new Set(turn.map((entry) => entry.id));
		fillRead.queue = fillRead.queue.filter((entry) => !taken.has(entry.id));
		for (const [index, { id, ownerId }] of turn.entries()) {
			if (over()) {
				fillRead.queue.unshift(...turn.slice(index));
				return 'over';
			}
			const goOn = await one(id);
			// The owner counts as served even when the pass ends at their note, as in
			// `reparsePendingNotes`.
			fillRead.lastOwner = ownerId;
			if (!goOn) {
				fillRead.queue.unshift(...turn.slice(index));
				return 'stopped';
			}
		}
	}
	return 'over';
}

/**
 * One pass of the fill of the values that notes stored before them lack: the plain text
 * (decision 0148) and the page metadata (decision 0146). It reads the live notes that are not
 * pending and lack a value whose end is not recorded, in batches of `batch` (`FILL_BATCH`) in
 * order of id, by the primary key, and serves each batch in turns between owners
 * (`fillInTurns`). One parse per note gives every value it lacks (`fillOne`). Each parse runs at
 * the background priority, for the background job's key, the note's last writer and the note,
 * as the pending notes are parsed (decisions 0142 and 0145), and starts no parse after
 * `budgetMs`. It never marks a note pending. A parse that found no free worker, or met a closed
 * pool, ends the pass. A parse cut otherwise counts a try in `meta_attempts` and sets
 * `meta_retry_at` as for a pending note (`countCutParse`): the note is not read again before
 * then, and after `REPARSE_MAX_ATTEMPTS` it waits for its next write. A pass that reaches the end
 * of the table records the end of each value that no live note lacks, none waiting out its
 * back-off either, and no pass reads the notes for that value again. A note left behind the
 * cursor waits for the next pass, which starts at the top again.
 */
export async function fillStoredValues(
	opts: { budgetMs?: number; ownersPerTurn?: number; batch?: number; now?: Date } = {}
): Promise<FillResult> {
	const now = opts.now ?? new Date();
	const started = performance.now();
	const result: FillResult = { filled: 0, cut: 0, done: false };
	const values = await valuesLeft();
	if (values.length === 0) return { ...result, done: true };
	const budgetMs = opts.budgetMs ?? REPARSE_BUDGET_MS;
	const over = () => performance.now() - started > budgetMs;
	const end = await fillInTurns(
		(id) => fillOne(id, values, now, result),
		() => readFillBatch(values, now, opts.batch ?? FILL_BATCH),
		over,
		opts.ownersPerTurn ?? OWNERS_PER_TURN
	);
	if (end !== 'empty') return result;
	for (const value of values) {
		const [left] = await db.execute<{ one: number }>(
			sql`select 1 as one from note where ${lacking([value])} limit 1`
		);
		if (left) continue;
		await db.insert(operationRun).values({ kind: FILL_VALUES[value] });
		fillDone.add(value);
		logger.info({ kind: FILL_VALUES[value] }, 'every note filled');
	}
	return { ...result, done: fillDone.size === Object.keys(FILL_VALUES).length };
}

/** The `operation_run` kind that records that every note has the words of its text. */
export const TEXT_WORDS_RUN = 'note_text_words_filled';

/**
 * The most notes one statement of `fillTextWords` takes, and the most bytes of text unless one
 * note alone has more. A write of one of those notes waits for the statement to end.
 */
const TEXT_WORDS_BATCH = 20;
const TEXT_WORDS_BATCH_BYTES = 1024 * 1024;

/** The time `fillTextWords` has in a tick however long the pending notes took before it. */
export const TEXT_WORDS_MIN_MS = 2_000;

/** This process found or recorded the end of `fillTextWords`. */
let textWordsDone = false;

/** The last id `fillTextWords` took: the next batch starts after it, on the primary key. */
let textWordsCursor: string | null = null;

/** Forgets what `fillTextWords` knows in this process, as a new process would. */
export function resetTextWordsFill(): void {
	textWordsDone = false;
	textWordsCursor = null;
}

/**
 * One pass of the fill of `note.text_words` (decision 0154) for the notes stored before the
 * column, the recycle bin included, in order of id. PostgreSQL makes the words, so no worker takes
 * part: an update that names the column runs the trigger `note_text_words_set`, and no other
 * column changes. Each statement takes at most `batch` notes and `batchBytes` of text, at least one
 * note, and leaves out those another transaction has locked, so it waits for no one. It starts no
 * batch after `budgetMs`. A pass that reaches the end of the table with no note left without words
 * records it, and no pass looks again: the trigger sets the column on every later write, of an
 * older release too.
 */
export async function fillTextWords(
	opts: { budgetMs?: number; batch?: number; batchBytes?: number } = {}
): Promise<{ filled: number; done: boolean }> {
	const { budgetMs = REPARSE_BUDGET_MS, batch = TEXT_WORDS_BATCH } = opts;
	const { batchBytes = TEXT_WORDS_BATCH_BYTES } = opts;
	const started = performance.now();
	if (!textWordsDone) {
		const runs = await db
			.select({ id: operationRun.id })
			.from(operationRun)
			.where(eq(operationRun.kind, TEXT_WORDS_RUN))
			.limit(1);
		textWordsDone = runs.length > 0;
	}
	let filled = 0;
	while (!textWordsDone && performance.now() - started <= budgetMs) {
		const after = textWordsCursor ? sql`and id > ${textWordsCursor}::uuid` : sql``;
		const [{ count, last }] = await db.execute<{ count: number; last: string | null }>(sql`
			with next as materialized (
				select id, size_bytes from note where text_words is null ${after}
				order by id limit ${batch}),
			taken as materialized (
				select id from (
					select id, sum(size_bytes) over (order by id) as bytes, row_number() over (order by id) as n
					from next) as running
				where n = 1 or bytes <= ${batchBytes}),
			filled as (
				update note set text_words = null where id in (
					select id from note where id in (select id from taken) and text_words is null
					for no key update skip locked)
				returning id)
			select (select max(id::text) from taken) as last, (select count(*)::int from filled) as count`);
		textWordsCursor = last;
		filled += count;
		if (last) continue;
		// The end of the table. A note that was locked waits for the next pass.
		const [left] = await db.execute(sql`select 1 from note where text_words is null limit 1`);
		if (left) break;
		await db.insert(operationRun).values({ kind: TEXT_WORDS_RUN });
		textWordsDone = true;
		logger.info({ kind: TEXT_WORDS_RUN }, 'every note filled');
	}
	return { filled, done: textWordsDone };
}

/** A note for the job, with its last writer, if it is live and still matches `where`. */
async function jobRow(id: string, where: SQL | undefined) {
	const [row] = await db
		.select({
			id: note.id,
			ownerId: note.ownerId,
			path: note.path,
			content: note.content,
			version: note.version,
			metaAttempts: note.metaAttempts,
			noPlainText: sql<boolean>`${note.plainText} is null`,
			noPageMeta: sql<boolean>`${pageMetaMissing}`,
			writer: noteVersion.actorUserId
		})
		.from(note)
		.leftJoin(
			noteVersion,
			and(eq(noteVersion.noteId, note.id), eq(noteVersion.version, note.version))
		)
		.where(and(eq(note.id, id), isNull(note.deletedAt), where));
	return row;
}

/** The background parse options for a note, which count for its last writer too. */
function backgroundParse(row: { id: string; ownerId: string; writer: string | null }) {
	return {
		logId: row.id,
		priority: 'background',
		quiet: true,
		owner: [BACKGROUND_OWNER, row.writer ?? row.ownerId],
		note: row.id
	} as const;
}

/**
 * Parses one note for the values among `values` it lacks and stores them if the note still has
 * the version it parsed and still lacks one; false when it found no free worker or the pool
 * closed. It asks for the targets of the page metadata only before the first cut parse of this
 * text. It stores only the plain text, the page metadata and the tries, which no index holds,
 * so the update leaves every index of `note` as it is (a HOT update, when the page has room).
 */
async function fillOne(
	id: string,
	values: FillValue[],
	now: Date,
	result: FillResult
): Promise<boolean> {
	const row = await jobRow(id, lacking(values));
	if (!row) return true;
	const plainText = values.includes('plainText') && row.noPlainText;
	const pageMeta = values.includes('pageMeta') && row.noPageMeta;
	let parsed: Parsed<NoteParse>;
	try {
		parsed = await analyzeParsed(row.content, row.path, {
			...backgroundParse(row),
			plainText,
			targets: pageMeta && row.metaAttempts === 0
		});
		if ('result' in parsed) {
			const stored = await db
				.update(note)
				.set({
					...(plainText ? { plainText: storable(parsed.result.plainText ?? '') } : {}),
					...(pageMeta ? { pageMeta: metaOf(parsed.result, row.content).pageMeta } : {}),
					metaAttempts: 0,
					metaRetryAt: null
				})
				.where(and(eq(note.id, row.id), eq(note.version, row.version), lacking(values)))
				.returning({ id: note.id });
			result.filled += stored.length;
			return true;
		}
	} catch (err) {
		// The note counts a try, so one note never stops the fill for the rest.
		parsed = { cut: STORE_FAILED };
		logger.warn({ note: row.id, err }, 'note plain text or page metadata could not be stored');
	}
	if (!countsAsTry(parsed.cut)) return false;
	const { attempts } = await countCutParse(row, now, false);
	if (attempts === 0) return true;
	result.cut++;
	logger.warn(
		{ note: row.id, reason: parsed.cut, attempts },
		'note plain text or page metadata not filled'
	);
	return true;
}

/** Parses one pending note; false when it found no free worker or the pool closed. */
async function reparseOne(id: string, now: Date, result: ReparseResult): Promise<boolean> {
	const row = await jobRow(id, eq(note.metaPending, true));
	if (!row) return true;
	let parsed: Parsed<NoteParse>;
	try {
		parsed = await parseStored(
			{ ...row, metaPending: true },
			{ ...backgroundParse(row), targets: true }
		);
	} catch (err) {
		// The note counts a try, so one note never stops the job for the rest.
		parsed = { cut: STORE_FAILED };
		logger.warn({ note: row.id, err }, 'note metadata could not be stored');
	}
	if ('result' in parsed) {
		result.parsed++;
		return true;
	}
	if (!countsAsTry(parsed.cut)) return false;
	const { attempts, retryAt } = await countCutParse(row, now);
	// The note changed meanwhile: its new write has its own parse.
	if (attempts === 0) return true;
	result.cut++;
	logger.warn(
		{ note: row.id, reason: parsed.cut, attempts, retryAt: retryAt?.toISOString() ?? null },
		retryAt ? 'note metadata still pending' : 'note metadata left pending until the next write'
	);
	return true;
}
