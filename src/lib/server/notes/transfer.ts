import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { note } from '#lib/server/db/schema.ts';
import { NoteError, normalizeNotePath, siteScope } from './scope';
import { writeNote } from './service';
import { MAX_NOTE_BYTES } from '#lib/notes/limits.ts';

/**
 * Import limits: enough for a large personal vault, small enough to refuse zip bombs. A file
 * above the note cap is skipped and reported; the zip as a whole stops only above `totalBytes`.
 */
export const IMPORT_LIMITS = {
	files: 5000,
	totalBytes: 50 * 1024 * 1024,
	fileBytes: MAX_NOTE_BYTES
};

/**
 * A download's file name as an RFC 8187 `filename*` value: percent-encoded UTF-8, with the
 * characters `encodeURIComponent` leaves but the header's grammar does not allow (`' ( ) *`).
 */
export function attachmentName(filename: string): string {
	const value = encodeURIComponent(filename).replace(
		/['()*]/g,
		(c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
	);
	return `attachment; filename*=UTF-8''${value}`;
}

/** Room in a request for the multipart form around the zip. */
const FORM_OVERHEAD = 64 * 1024;

/**
 * The largest zip an import takes on this server: the import's own limit, or less when the
 * server's request size limit (BODY_SIZE_LIMIT) is lower. The import page states this one.
 */
export function importMaxBytes(bodyLimit: number): number {
	return Math.max(0, Math.min(IMPORT_LIMITS.totalBytes, bodyLimit - FORM_OVERHEAD));
}

/**
 * Every live note of the person as markdown files inside one folder named after the export.
 * With `within`, only the notes of that folder, with paths relative to it (a team space).
 */
export async function exportNotebook(
	userId: string,
	root: string,
	opts: { within?: string } = {}
): Promise<Uint8Array> {
	const prefix = opts.within ? `${opts.within}/` : '';
	const rows = await db
		.select({ path: note.path, content: note.content })
		.from(note)
		.where(
			and(
				eq(note.ownerId, userId),
				isNull(note.deletedAt),
				prefix ? sql`starts_with(${note.path}, ${prefix})` : undefined
			)
		)
		.orderBy(asc(note.path));
	const files: Zippable = {};
	for (const r of rows) files[`${root}/${r.path.slice(prefix.length)}`] = strToU8(r.content);
	return zipSync(files, { level: 6 });
}

export interface ImportResult {
	created: number;
	updated: number;
	skipped: number;
	/** Files that are not markdown, or whose names cannot be note paths. */
	ignored: string[];
	/** Markdown files above the note cap, left out. */
	tooLarge: string[];
	/** Notes not imported because another change held their turn too long: import them again. */
	busy?: string[];
	/** The note limit stopped the import before the end. */
	limitReached?: boolean;
	/** The storage cap stopped the import before the end. */
	storageFull?: boolean;
}

export class ImportError extends Error {
	constructor(
		readonly code: 'not_zip' | 'too_large' | 'too_many',
		message: string
	) {
		super(message);
	}
}

/** Drops one folder that wraps every file (as exports and most zip tools create). */
function stripCommonRoot(paths: string[]): (path: string) => string {
	const roots = new Set(paths.map((p) => (p.includes('/') ? p.split('/')[0] : '')));
	if (roots.size !== 1 || roots.has('')) return (p) => p;
	const [root] = roots;
	return (p) => (p.startsWith(`${root}/`) ? p.slice(root.length + 1) : p);
}

/**
 * Imports the markdown files of a zip as notes. Existing notes are skipped, or
 * replaced (as a new version) when `overwrite` is set. Other files are ignored:
 * the notebook holds no attachments. It throws the refusal of a suspended account
 * (`assertNotSuspended`) at the first file that gets it; the notes before it stay.
 */
export async function importZip(
	userId: string,
	bytes: Uint8Array,
	opts: { overwrite: boolean }
): Promise<ImportResult> {
	let total = 0;
	let count = 0;
	let files: Record<string, Uint8Array>;
	// Names as the zip has them; reported without the common root below.
	const oversized: string[] = [];
	try {
		files = unzipSync(bytes, {
			filter: (file) => {
				if (file.name.endsWith('/')) return false;
				count++;
				total += file.originalSize;
				if (count > IMPORT_LIMITS.files) throw new ImportError('too_many', 'Too many files');
				if (total > IMPORT_LIMITS.totalBytes) {
					throw new ImportError('too_large', 'The zip is too large');
				}
				if (file.originalSize > IMPORT_LIMITS.fileBytes) {
					oversized.push(file.name);
					return false;
				}
				return true;
			}
		});
	} catch (err) {
		if (err instanceof ImportError) throw err;
		throw new ImportError('not_zip', 'This file is not a zip archive');
	}

	const result: ImportResult = { created: 0, updated: 0, skipped: 0, ignored: [], tooLarge: [] };
	// macOS adds `__MACOSX/` and `._` files to zips: never notes, never listed.
	const macOnly = (n: string) => n.startsWith('__MACOSX/') || /(^|\/)\._/.test(n);
	const hidden = (n: string) => /(^|\/)\./.test(n);
	const visible = (n: string) => !macOnly(n) && !hidden(n);
	const names = Object.keys(files).filter(visible);
	const big = oversized.filter(visible);
	// A name that starts with a dot is hidden (as in Obsidian) and no note may have one; a
	// markdown file under such a name is left out and listed, never dropped without a word.
	const hiddenNotes = [...Object.keys(files), ...oversized].filter(
		(n) => !macOnly(n) && hidden(n) && /\.md$/i.test(n)
	);
	const strip = stripCommonRoot([...names, ...big]);
	for (const name of hiddenNotes.sort()) result.ignored.push(strip(name));
	for (const name of big.sort()) {
		if (/\.md$/i.test(name)) result.tooLarge.push(strip(name));
		else result.ignored.push(strip(name));
	}
	const scope = siteScope(userId);
	for (const name of names.sort()) {
		const relative = strip(name);
		if (!/\.md$/i.test(relative)) {
			result.ignored.push(relative);
			continue;
		}
		let path: string;
		try {
			path = normalizeNotePath(relative);
		} catch {
			result.ignored.push(relative);
			continue;
		}
		try {
			const r = await writeNote(scope, path, strFromU8(files[name]), {
				expectedVersion: opts.overwrite ? undefined : 0
			});
			if (r.created) result.created++;
			else result.updated++;
		} catch (err) {
			if (err instanceof NoteError && err.code === 'limit') {
				// The notebook is full: stop here and say so; nothing already imported is undone.
				result.limitReached = true;
				break;
			}
			if (err instanceof NoteError && err.code === 'storage_full') {
				result.storageFull = true;
				break;
			}
			// Every file after it has the same answer.
			if (err instanceof NoteError && err.reason === 'suspended') throw err;
			if (err instanceof NoteError && err.code === 'conflict') result.skipped++;
			else if (err instanceof NoteError && err.code === 'too_large') result.tooLarge.push(relative);
			else if (err instanceof NoteError && err.code === 'busy') (result.busy ??= []).push(relative);
			else if (err instanceof NoteError) result.ignored.push(relative);
			else throw err;
		}
	}
	return result;
}
