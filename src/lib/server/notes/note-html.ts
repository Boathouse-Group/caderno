import { noteHref } from '#lib/notes/href.ts';
import { fixedMountPath, mountAt } from '#lib/notes/mount-path.ts';
import { MAX_EMBED_CHARS, MAX_EMBED_DEPTH } from '#lib/markdown/render.ts';
import { rendererWords } from '#lib/markdown/words.ts';
import { targetsAt, type TargetParts } from '#lib/markdown/obsidian.ts';
import {
	NO_CONTEXT,
	type LinkTarget,
	type NoteContext,
	type ReadNote,
	type RenderWords
} from '#lib/markdown/render-data.ts';
import { logPlainNote, RenderBudget } from '#lib/server/render/note-render.ts';
import { isRenderError } from '#lib/server/render/pool.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import type { NoteMeta } from '#lib/server/render/note-parse.ts';
import { NoteError, personOf, type Scope } from './scope';
import { PageReads, readNote, resolveLinks } from './workspace';

/** Notes one page reads for its embeds, the note itself aside. */
export const MAX_EMBEDDED_NOTES = 20;

/** Reads of one level that run at once: a page leaves most of the database pool to others. */
export const EMBED_READS_AT_ONCE = 4;

/**
 * `fn` over `items`, with `EMBED_READS_AT_ONCE` running at a time: a slow item holds one slot,
 * not a group. The results are in the order of the items. After a failure no item starts.
 */
async function mapLimited<T, R>(
	items: T[],
	fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
	const results = new Array<R>(items.length);
	let next = 0;
	let failed = false;
	const slot = async () => {
		while (!failed && next < items.length) {
			const index = next++;
			try {
				results[index] = await fn(items[index], index);
			} catch (err) {
				failed = true;
				throw err;
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(EMBED_READS_AT_ONCE, items.length) }, slot));
	return results;
}

/** The notes of one level of a page, with the targets their last parse stored, if any. */
type Level = { path: string; content: string; title?: string; targets: TargetParts | null }[];

/**
 * The link and embed targets of each note of a level, in its order: from the targets its last
 * parse stored, for the path the note has for this reader (decision 0146), and from one targets
 * job in the worker for the notes without them. `text` is the note's own text when the level is
 * the note alone, so a time-out there is the note's own (`RenderBudget.run`).
 */
async function levelTargets(
	level: Level,
	budget: RenderBudget,
	text?: string
): Promise<{ links: string[]; embeds: string[] }[]> {
	const unknown = level
		.filter((note) => !note.targets)
		.map(({ path, content, title }) => ({ path, content, title }));
	const found = unknown.length ? await budget.run({ kind: 'targets', notes: unknown }, text) : [];
	let next = 0;
	return level.map((note) =>
		note.targets ? targetsAt(note.targets, note.path, note.title) : found[next++]
	);
}

/**
 * What the renderer needs to show a note to this reader (decisions 0115 and 0131): where each
 * link of the note goes, and the notes its embeds (`![[Note]]`) name, read beforehand with the
 * same scope as every read, so an embed of a note the reader cannot open looks like a missing
 * link. Each embedded note's own links and embeds resolve from its own place. Embeds nest up
 * to `MAX_EMBED_DEPTH`, at most `MAX_EMBEDDED_NOTES` notes are read, each once however often it
 * is embedded, and their text adds up to `MAX_EMBED_CHARS` at most; past that, and for a loop,
 * an embed is a link.
 *
 * The targets of each note come from what its last parse stored (decision 0146), for the path
 * the note has for this reader, or else from the render worker (decision 0135), one call per
 * level of embeds for the notes without them. The notes of one level resolve their links, and
 * the notes they embed are read, 4 at a time; the limits apply in the order the level names
 * them, as if they were read one by one.
 * The page reads each notebook's folder flags and the reader's mounts once (`PageReads`).
 *
 * In the context a note of a mount has the fixed form of its path (`mount-path.ts`), so that its
 * relative links stay in its mount wherever the reader placed it. The links lead to the paths the
 * reader sees.
 *
 * `targets` are resolved too, so the caller gets them in the same map (`resolved`). `page` has
 * the title the note renders with, which leaves out the targets of a leading heading that
 * holds it.
 */
export async function noteRenderContext(
	scope: Scope,
	path: string,
	content: string,
	targets: string[],
	budget: RenderBudget,
	page: {
		title?: string;
		reads?: PageReads;
		/** The targets the note's last parse stored (decision 0146); else a job lists them. */
		targets?: TargetParts | null;
	} = {}
): Promise<{ resolved: Map<string, string | null>; context: NoteContext }> {
	const reads = page.reads ?? new PageReads();
	const mounts = await reads.mounts(scope);
	const keyOf = (seen: string): string => {
		const at = mountAt(mounts, seen);
		return at ? fixedMountPath(at.mount.mount, at.inside) : seen;
	};
	const targetOf = (seen: string | null): LinkTarget | null =>
		seen ? { path: keyOf(seen), href: noteHref(seen) } : null;
	const notes = new Map<string, ReadNote | null>();
	let resolved = new Map<string, string | null>();
	/** Notes read but left out for the text budget: they stay links, and are not read again. */
	const overBudget = new Set<string>();
	let chars = 0;

	/** The note at `found` with its stored targets, or null when the reader cannot open it. */
	const read = (found: string) =>
		readNote(scope, found, { reads, pageMeta: true }).then(
			(note) => ({ content: note.content, targets: note.stored?.pageMeta.targets ?? null }),
			(err: unknown) => {
				if (err instanceof NoteError) return null;
				throw err;
			}
		);

	let level: Level = [
		{ path: keyOf(path), content, title: page.title, targets: page.targets ?? null }
	];
	for (let depth = 0; level.length > 0; depth++) {
		// The first level is the note alone: a time-out there is the note's own.
		const refs = await levelTargets(level, budget, depth === 0 ? content : undefined);
		const links = await mapLimited(level, (note, i) =>
			resolveLinks(
				scope,
				note.path,
				[...new Set([...(depth === 0 ? targets : []), ...refs[i].links, ...refs[i].embeds])],
				reads
			)
		);
		if (depth === 0) resolved = links[0];
		for (const [i, note] of level.entries()) {
			notes.set(note.path, {
				content: note.content,
				links: new Map([...links[i]].map(([target, found]) => [target, targetOf(found)]))
			});
		}
		if (depth >= MAX_EMBED_DEPTH) break;
		// The notes this level embeds, in the order it names them, each once.
		const wanted = [
			...new Set(
				level.flatMap((_, i) =>
					refs[i].embeds
						.map((target) => links[i].get(target))
						.filter((found): found is string => !!found)
						.map(keyOf)
				)
			)
		].filter((found) => !notes.has(found) && !overBudget.has(found));
		const next: Level = [];
		// A note left out for the text budget frees its place for the next one: read again then.
		while (wanted.length > 0 && notes.size <= MAX_EMBEDDED_NOTES) {
			const batch = wanted.splice(0, MAX_EMBEDDED_NOTES + 1 - notes.size);
			const contents = await mapLimited(batch, read);
			for (const [i, found] of batch.entries()) {
				const text = contents[i];
				if (text !== null && chars + text.content.length > MAX_EMBED_CHARS) {
					overBudget.add(found);
					continue;
				}
				// Gone (null) for good when the reader cannot open it, else until the next level.
				notes.set(found, null);
				if (text === null) continue;
				chars += text.content.length;
				next.push({ path: found, ...text });
			}
		}
		level = next;
	}
	return { resolved, context: { path: keyOf(path), notes } };
}

/**
 * What the reader's browser renders a note page from (decision 0150): the context of the note
 * for this reader and the page's words. The browser gets the note's text apart.
 */
export interface NoteRender {
	context: NoteContext;
	words: RenderWords;
}

/**
 * What the reader's browser renders a text from when no note is around it, a version or a
 * built-in skill (decision 0151): its links and embeds lead nowhere, so no other note is read
 * and none reaches the browser.
 */
export function textRender(): NoteRender {
	return { context: NO_CONTEXT, words: { words: rendererWords(getLocale()) } };
}

/**
 * What the reader's browser needs to render a note page (decision 0150), and where the note's
 * `targets` go. Only notes this reader can open are in it (decision 0115). A note whose
 * metadata is `stored` (decision 0146) takes its link and embed targets from it, so the page
 * runs no job in the worker pool when its embedded notes have stored targets too; for the
 * notes without them a `targets` job runs, as before. When that job runs out of time or fails,
 * `render` is null: the page shows the note as plain text, and its `targets` are resolved
 * without it. Such a job holds at most one worker for the reader, and a time-out in a job that
 * reads the note alone is remembered for the reader (`RenderBudget`, decision 0145). The folder
 * flags and mounts it reads are those of the moment it starts.
 */
export async function noteRenderInput(
	scope: Scope,
	note: { id: string; path: string; content: string; stored?: NoteMeta | null },
	targets: string[],
	words: Omit<RenderWords, 'words'>
): Promise<{ render: NoteRender | null; resolved: Map<string, string | null> }> {
	const reads = new PageReads();
	const person = personOf(scope);
	const budget = new RenderBudget(undefined, { person, note: note.id });
	const pageWords = { ...words, words: rendererWords(getLocale()) };
	try {
		const { context, resolved } = await noteRenderContext(
			scope,
			note.path,
			note.content,
			targets,
			budget,
			{ title: words.title, reads, targets: note.stored?.pageMeta.targets }
		);
		return { render: { context, words: pageWords }, resolved };
	} catch (err) {
		if (!isRenderError(err)) throw err;
		logPlainNote(err, note.id);
		return {
			render: null,
			resolved: await resolveLinks(scope, note.path, [...new Set(targets)], reads)
		};
	}
}
