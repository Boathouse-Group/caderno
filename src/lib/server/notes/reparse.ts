import { and, eq, isNull, sql } from 'drizzle-orm';
import type { NoteAnalysis } from '#lib/markdown/extract.ts';
import { db } from '#lib/server/db/index.ts';
import { note, noteVersion } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import {
	analyzeParsed,
	metaOf,
	type ParseOptions,
	type Parsed
} from '#lib/server/render/note-parse.ts';

/**
 * Pending metadata (decision 0138). A write stores a note's text with its metadata marked
 * pending, then parses the text in a worker and stores the front matter, tags and links if the
 * note still has that version. A read whose parse succeeds stores them the same way. The
 * background job parses the notes that are still pending.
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

/**
 * Whether a cut parse counts as a try of the note: it ran out of time or failed. A parse that
 * found no free worker, met a closed pool or gave its place to a newer one says nothing about
 * the note.
 */
export function countsAsTry(reason: string): boolean {
	return reason === 'RenderTimeout' || reason === 'RenderFailed';
}

/** The note a parse read: its metadata is stored only if it still has this version. */
export interface ParsedNote {
	id: string;
	version: number;
}

/**
 * Stores the metadata of `analysis` for the note, if it still has the version that was parsed
 * and is still pending; a note written since has its own parse or mark.
 */
export async function storeParsedMeta(row: ParsedNote, analysis: NoteAnalysis): Promise<void> {
	await db
		.update(note)
		.set({ ...metaOf(analysis), metaPending: false, metaAttempts: 0, metaRetryAt: null })
		.where(and(eq(note.id, row.id), eq(note.version, row.version), eq(note.metaPending, true)));
}

/**
 * Counts a cut parse of the note's version as a try, if the note still has that version and is
 * pending: the next try after `reparseBackoffMs`, none after `REPARSE_MAX_ATTEMPTS` (the note
 * then waits for its next write). Answers 0 attempts when the note no longer matches.
 */
export async function countCutParse(
	row: ParsedNote,
	now = new Date()
): Promise<{ attempts: number; retryAt: Date | null }> {
	// The count goes up in the database, so two cut parses of one version count two tries.
	const same = and(eq(note.id, row.id), eq(note.version, row.version), eq(note.metaPending, true));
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
 */
export async function parseStored(
	row: ParsedNote & { path: string; content: string; metaPending: boolean },
	options: ParseOptions
): Promise<Parsed<NoteAnalysis>> {
	const parsed = await analyzeParsed(row.content, row.path, { ...options, note: row.id });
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
	const parsed = await parseStored(
		{ ...row, metaPending: true },
		{
			logId: row.id,
			priority: 'background',
			quiet: true,
			owner: [BACKGROUND_OWNER, row.writer ?? row.ownerId]
		}
	);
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
