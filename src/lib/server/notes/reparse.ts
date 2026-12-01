import { and, eq, isNull, sql } from 'drizzle-orm';
import type { NoteAnalysis } from '#lib/markdown/extract.ts';
import { db } from '#lib/server/db/index.ts';
import { note } from '#lib/server/db/schema.ts';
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
 * Parses a note's stored text in a worker and, when the parse finishes, stores its metadata
 * with `storeParsedMeta` if the note is pending.
 */
export async function parseStored(
	row: ParsedNote & { path: string; content: string; metaPending: boolean },
	options: ParseOptions
): Promise<Parsed<NoteAnalysis>> {
	const parsed = await analyzeParsed(row.content, row.path, options);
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
 * The pool's person for every parse of the job: one at a time, and never a person's own, so a
 * person's write never waits behind the job's parse of their note.
 */
const BACKGROUND_OWNER = '\0background';

/**
 * One pass of the job, as if it were `now`. Each turn takes the oldest due note of each owner
 * (a person's notebook, or a team space), oldest first, and parses them one after another at
 * the background priority, which starts only while another worker is idle (`RenderPool`). The
 * pass starts no parse after `budgetMs`. A parse that found no free worker counts no try and
 * ends the pass; one cut otherwise counts a try and sets the next one after `reparseBackoffMs`, and after
 * `REPARSE_MAX_ATTEMPTS` the note waits for its next write.
 */
export async function reparsePendingNotes(
	now = new Date(),
	opts: { budgetMs?: number } = {}
): Promise<ReparseResult> {
	const budgetMs = opts.budgetMs ?? REPARSE_BUDGET_MS;
	const started = performance.now();
	const over = () => performance.now() - started > budgetMs;
	const result: ReparseResult = { parsed: 0, cut: 0 };
	const tried: string[] = [];
	while (!over()) {
		const skip = tried.length
			? sql`and id not in (${sql.join(
					tried.map((id) => sql`${id}`),
					sql`, `
				)})`
			: sql``;
		const turn = await db.execute<{ id: string }>(sql`
			select id from (
				select distinct on (owner_id) id, meta_retry_at, updated_at
				from note
				where meta_pending and deleted_at is null
					and meta_attempts < ${REPARSE_MAX_ATTEMPTS}
					and (meta_retry_at is null or meta_retry_at <= ${now.toISOString()}::timestamptz)
					${skip}
				order by owner_id, meta_retry_at asc nulls first, updated_at, id
			) oldest
			order by meta_retry_at asc nulls first, updated_at, id
			limit ${OWNERS_PER_TURN}`);
		if (turn.length === 0) break;
		const ids = turn.map((r) => r.id);
		tried.push(...ids);
		for (const id of ids) {
			if (over()) break;
			// The workers are busy with people's work: the pass ends here.
			if (!(await reparseOne(id, now, result))) return result;
		}
	}
	return result;
}

/** Parses one pending note; false when it found no free worker. */
async function reparseOne(id: string, now: Date, result: ReparseResult): Promise<boolean> {
	const [row] = await db
		.select({
			id: note.id,
			path: note.path,
			content: note.content,
			version: note.version,
			metaAttempts: note.metaAttempts
		})
		.from(note)
		.where(and(eq(note.id, id), eq(note.metaPending, true), isNull(note.deletedAt)));
	if (!row) return true;
	const parsed = await parseStored(
		{ ...row, metaPending: true },
		{ logId: row.id, priority: 'background', quiet: true, owner: BACKGROUND_OWNER }
	);
	if ('result' in parsed) {
		result.parsed++;
		return true;
	}
	if (parsed.cut === 'RenderBusy') return false;
	const attempts = row.metaAttempts + 1;
	const last = attempts >= REPARSE_MAX_ATTEMPTS;
	const retryAt = last ? null : new Date(now.getTime() + reparseBackoffMs(attempts));
	await db
		.update(note)
		.set({ metaAttempts: attempts, metaRetryAt: retryAt })
		.where(and(eq(note.id, row.id), eq(note.version, row.version), eq(note.metaPending, true)));
	logger.warn(
		{ note: row.id, reason: parsed.cut, attempts, retryAt: retryAt?.toISOString() ?? null },
		last ? 'note metadata left pending until the next write' : 'note metadata still pending'
	);
	result.cut++;
	return true;
}
