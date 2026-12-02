import { and, eq, isNull, sql } from 'drizzle-orm';
import type { NoteAnalysis } from '#lib/markdown/extract.ts';
import { db } from '#lib/server/db/index.ts';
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
 * pending, then parses the text in a worker and stores the front matter, tags, links and plain
 * text (decision 0148) if the note still has that version. A read whose parse succeeds stores
 * them the same way. The background job parses the notes that are still pending, then fills
 * the plain text of notes stored before it existed.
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
 * Stores the metadata and the plain text of `analysis` for the note, if it still has the version
 * that was parsed and is still pending; a note written since has its own parse or mark.
 */
export async function storeParsedMeta(
	row: ParsedNote,
	analysis: NoteAnalysis & { plainText?: string }
): Promise<void> {
	await db
		.update(note)
		.set({
			...metaOf(analysis),
			plainText: analysis.plainText === undefined ? null : storable(analysis.plainText),
			metaPending: false,
			metaAttempts: 0,
			metaRetryAt: null
		})
		.where(and(eq(note.id, row.id), eq(note.version, row.version), eq(note.metaPending, true)));
}

/**
 * Counts a cut parse of the note's version as a try, if the note still has that version and is
 * pending (or is not, for `pending: false`, the fill of its plain text): the next try after
 * `reparseBackoffMs`, none after `REPARSE_MAX_ATTEMPTS` (the note then waits for its next
 * write). Answers 0 attempts when the note no longer matches.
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
 * and plain text with `storeParsedMeta` if the note is pending. The parse names its note to the
 * pool (`RunOptions.note`), so it goes behind other notes' jobs while its note has a job running.
 */
export async function parseStored(
	row: ParsedNote & { path: string; content: string; metaPending: boolean },
	options: ParseOptions
): Promise<Parsed<NoteAnalysis>> {
	const parsed = await analyzeParsed(row.content, row.path, {
		...options,
		note: row.id,
		plainText: row.metaPending
	});
	if ('result' in parsed && row.metaPending) await storeParsedMeta(row, parsed.result);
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
 * tick. Per process; the tick runs in one process at a time.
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

/** The most notes one pass of `fillPlainTexts` reads. */
export const FILL_NOTES_PER_PASS = 500;

/** This process found `PLAIN_TEXT_RUN`, or recorded it: the fill reads nothing more. */
let fillDone = false;

/** The owner whose note the fill tried last, as `lastOwner` is for the pending notes. */
let lastFillOwner: string | null = null;

export interface FillResult {
	/** Notes whose plain text the fill stored. */
	filled: number;
	/** Notes whose parse was cut, each a try. */
	cut: number;
	/** No live note is left without its plain text, and `PLAIN_TEXT_RUN` is recorded. */
	done: boolean;
}

/**
 * One pass of the fill of the plain text of the notes stored before it existed (decision
 * 0148). It reads at most `notesPerPass` live notes that are not pending and have no plain
 * text, the first note of each owner before the second of any, the owners in order of id from
 * the one after the owner it tried last. It parses them one after another at the background
 * priority, for the background job's key and the note's last writer, as the pending notes are
 * parsed (decision 0142), and stores each plain text if the note still has the version it
 * parsed. It never marks a note pending. It starts no parse after `budgetMs`. A parse that found
 * no free worker, or met a closed pool, ends the pass. A parse cut otherwise counts a try in
 * `meta_attempts` and sets `meta_retry_at` as for a pending note (`countCutParse`): the note is
 * not read again before then, and after `REPARSE_MAX_ATTEMPTS` it waits for its next write. A
 * pass that finds no such note, none waiting out its back-off either, records `PLAIN_TEXT_RUN`,
 * and no pass reads the notes again.
 */
export async function fillPlainTexts(
	opts: { budgetMs?: number; notesPerPass?: number; now?: Date } = {}
): Promise<FillResult> {
	const now = opts.now ?? new Date();
	const started = performance.now();
	const result: FillResult = { filled: 0, cut: 0, done: false };
	if (!fillDone) {
		const [recorded] = await db
			.select({ id: operationRun.id })
			.from(operationRun)
			.where(eq(operationRun.kind, PLAIN_TEXT_RUN))
			.limit(1);
		fillDone = recorded !== undefined;
	}
	if (fillDone) return { ...result, done: true };
	const budgetMs = opts.budgetMs ?? REPARSE_BUDGET_MS;
	const over = () => performance.now() - started > budgetMs;
	if (over()) return result;
	const after = lastFillOwner;
	const order = after === null ? sql`nth, owner_id` : sql`nth, owner_id <= ${after}, owner_id`;
	const rows = await db.execute<{ id: string; owner_id: string }>(sql`
		select id, owner_id from (
			select id, owner_id, row_number() over (partition by owner_id order by id) as nth
			from note
			where plain_text is null and not meta_pending and deleted_at is null
				and meta_attempts < ${REPARSE_MAX_ATTEMPTS}
				and (meta_retry_at is null or meta_retry_at <= ${now.toISOString()}::timestamptz)
		) without
		order by ${order}
		limit ${opts.notesPerPass ?? FILL_NOTES_PER_PASS}`);
	if (rows.length === 0) {
		// A note that waits out its back-off is not done.
		const [waiting] = await db.execute<{ one: number }>(sql`
			select 1 as one from note
			where plain_text is null and not meta_pending and deleted_at is null
				and meta_attempts < ${REPARSE_MAX_ATTEMPTS}
			limit 1`);
		if (waiting) return result;
		await db.insert(operationRun).values({ kind: PLAIN_TEXT_RUN });
		fillDone = true;
		return { ...result, done: true };
	}
	for (const { id, owner_id } of rows) {
		if (over()) break;
		const goOn = await fillOne(id, now, result);
		lastFillOwner = owner_id;
		if (!goOn) break;
	}
	return result;
}

/** Forgets what the fill knows in this process, as a new process would. */
export function resetFill(): void {
	fillDone = false;
	lastFillOwner = null;
}

/** Fills one note's plain text; false when it found no free worker or the pool closed. */
async function fillOne(id: string, now: Date, result: FillResult): Promise<boolean> {
	const without = and(isNull(note.plainText), eq(note.metaPending, false), isNull(note.deletedAt));
	const [row] = await db
		.select({
			id: note.id,
			ownerId: note.ownerId,
			path: note.path,
			content: note.content,
			version: note.version,
			writer: noteVersion.actorUserId
		})
		.from(note)
		.leftJoin(
			noteVersion,
			and(eq(noteVersion.noteId, note.id), eq(noteVersion.version, note.version))
		)
		.where(and(eq(note.id, id), without));
	if (!row) return true;
	let parsed: Parsed<NoteAnalysis & { plainText?: string }>;
	try {
		parsed = await analyzeParsed(row.content, row.path, {
			logId: row.id,
			priority: 'background',
			quiet: true,
			owner: [BACKGROUND_OWNER, row.writer ?? row.ownerId],
			note: row.id,
			plainText: true
		});
		if ('result' in parsed) {
			// Only the plain text and the tries, which no index holds: the update leaves every index of
			// `note` as it is (a HOT update, when the page has room).
			const stored = await db
				.update(note)
				.set({
					plainText: storable(parsed.result.plainText ?? ''),
					metaAttempts: 0,
					metaRetryAt: null
				})
				.where(and(eq(note.id, row.id), eq(note.version, row.version), without))
				.returning({ id: note.id });
			result.filled += stored.length;
			return true;
		}
	} catch (err) {
		// The note counts a try, so one note never stops the fill for the rest.
		parsed = { cut: STORE_FAILED };
		logger.warn({ note: row.id, err }, 'note plain text could not be stored');
	}
	if (!countsAsTry(parsed.cut)) return false;
	const { attempts } = await countCutParse(row, now, false);
	if (attempts === 0) return true;
	result.cut++;
	logger.warn({ note: row.id, reason: parsed.cut, attempts }, 'note plain text not filled');
	return true;
}

/** Parses one pending note; false when it found no free worker or the pool closed. */
async function reparseOne(id: string, now: Date, result: ReparseResult): Promise<boolean> {
	const [row] = await db
		.select({
			id: note.id,
			ownerId: note.ownerId,
			path: note.path,
			content: note.content,
			version: note.version,
			writer: noteVersion.actorUserId
		})
		.from(note)
		.leftJoin(
			noteVersion,
			and(eq(noteVersion.noteId, note.id), eq(noteVersion.version, note.version))
		)
		.where(and(eq(note.id, id), eq(note.metaPending, true), isNull(note.deletedAt)));
	if (!row) return true;
	let parsed: Parsed<NoteAnalysis>;
	try {
		parsed = await parseStored(
			{ ...row, metaPending: true },
			{
				logId: row.id,
				priority: 'background',
				quiet: true,
				owner: [BACKGROUND_OWNER, row.writer ?? row.ownerId]
			}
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
