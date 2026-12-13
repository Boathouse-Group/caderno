import { and, eq, inArray, isNull, notExists } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { note, operationRun, team } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { NoteError, siteScope } from '#lib/server/notes/scope.ts';
import { deleteNote } from '#lib/server/notes/service.ts';
import { baseCopyPath, baseSkills, DEFAULT_VERSION_KEY, sameAsDefault } from './skills';

/** The `operation_run` kind that records the one run of `returnUnchangedCopiesOnce`. */
export const UNCHANGED_COPIES_RUN = 'skill_copies_returned';

/**
 * Sends copies of built-in skills that say nothing the shipped text does not (`sameAsDefault`)
 * back to the built-in skill: each goes to the recycle bin, as "Back to the default" does. Only
 * a copy with a `default-version` line counts, and a team account's notes are left alone. With
 * `owners`, only their notebooks. Logs each copy that went, by owner and path. Returns how
 * many copies went.
 */
export async function returnUnchangedCopies(owners?: string[]): Promise<number> {
	return (await sendCopiesBack(owners)).returned;
}

/**
 * `returnUnchangedCopies`, and how many copies it left for a later run: their note was busy, or
 * the account of their owner is suspended.
 */
async function sendCopiesBack(owners?: string[]): Promise<{ returned: number; left: number }> {
	const byPath = new Map(baseSkills.map((s) => [baseCopyPath(s.name), s.name]));
	const rows = await db
		.select({
			ownerId: note.ownerId,
			path: note.path,
			content: note.content,
			version: note.version,
			frontmatter: note.frontmatter
		})
		.from(note)
		.where(
			and(
				isNull(note.deletedAt),
				inArray(note.path, [...byPath.keys()]),
				owners ? inArray(note.ownerId, owners) : undefined,
				notExists(db.select({ id: team.id }).from(team).where(eq(team.ownerUserId, note.ownerId)))
			)
		);
	let returned = 0;
	let left = 0;
	for (const row of rows) {
		const name = byPath.get(row.path);
		// The front matter the last write stored: the server parses no note here (decision 0138).
		const copied = row.frontmatter[DEFAULT_VERSION_KEY] != null;
		if (!name || !copied || !sameAsDefault(name, row.content)) continue;
		try {
			// The version check leaves a copy the person changed since it was read.
			await deleteNote(siteScope(row.ownerId), row.path, { expectedVersion: row.version });
			returned++;
			// The note's history names the person as the one who deleted it; this line says why.
			logger.info(
				{ ownerId: row.ownerId, path: row.path },
				'unchanged copy of a built-in skill sent to the bin'
			);
		} catch (err) {
			if (!(err instanceof NoteError)) throw err;
			if (err.code === 'busy' || err.reason === 'suspended') left++;
		}
	}
	return { returned, left };
}

/**
 * `returnUnchangedCopies` once per installation, at start-up: a row in `operation_run` says it
 * ran. Returns null when it had already run. A run that left a copy for later, because its note
 * was busy or the account of its owner is suspended, leaves no row, so the next start runs it
 * again.
 */
export async function returnUnchangedCopiesOnce(owners?: string[]): Promise<number | null> {
	const [done] = await db
		.select({ id: operationRun.id })
		.from(operationRun)
		.where(eq(operationRun.kind, UNCHANGED_COPIES_RUN))
		.limit(1);
	if (done) return null;
	const { returned, left } = await sendCopiesBack(owners);
	if (left === 0) await db.insert(operationRun).values({ kind: UNCHANGED_COPIES_RUN });
	return returned;
}
