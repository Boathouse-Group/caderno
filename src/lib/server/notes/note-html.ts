import { noteHref } from '#lib/notes/href.ts';
import { MAX_EMBED_CHARS, MAX_EMBED_DEPTH, type RendererWords } from '#lib/markdown/render.ts';
import { rendererWords } from '#lib/markdown/words.ts';
import type { LinkTarget, NoteContext, ReadNote, RenderWords } from '#lib/markdown/render-data.ts';
import {
	logPlainNote,
	plainNoteHtml,
	RenderBudget,
	renderInWorker
} from '#lib/server/render/note-render.ts';
import { isRenderError } from '#lib/server/render/pool.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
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

function targetOf(path: string | null): LinkTarget | null {
	return path ? { path, href: noteHref(path) } : null;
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
 * The targets of each note come from the render worker (decision 0135), one call per level of
 * embeds. The notes of one level resolve their links, and the notes they embed are read, 4 at a
 * time; the limits apply in the order the level names them, as if they were read one by one.
 * The page reads each notebook's folder flags and the reader's mounts once (`PageReads`).
 *
 * `targets` are resolved too, so the caller gets them in the same map (`resolved`). `page` has
 * the words and title the note renders with: the worker then keeps each note's parsed tree for
 * the render.
 */
export async function noteRenderContext(
	scope: Scope,
	path: string,
	content: string,
	targets: string[],
	budget: RenderBudget,
	page: { title?: string; words?: RendererWords; reads?: PageReads } = {}
): Promise<{ resolved: Map<string, string | null>; context: NoteContext }> {
	const reads = page.reads ?? new PageReads();
	const notes = new Map<string, ReadNote | null>();
	let resolved = new Map<string, string | null>();
	/** Notes read but left out for the text budget: they stay links, and are not read again. */
	const overBudget = new Set<string>();
	let chars = 0;

	/** The note at `found`, or null when the reader cannot open it. */
	const read = (found: string) =>
		readNote(scope, found, { reads }).then(
			(note) => note.content,
			(err: unknown) => {
				if (err instanceof NoteError) return null;
				throw err;
			}
		);

	let level: { path: string; content: string; title?: string }[] = [
		{ path, content, title: page.title }
	];
	for (let depth = 0; level.length > 0; depth++) {
		// The first level is the note alone: a time-out there is the note's own.
		const refs = await budget.run(
			{ kind: 'targets', notes: level, words: page.words },
			depth === 0 ? content : undefined
		);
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
				)
			)
		].filter((found) => !notes.has(found) && !overBudget.has(found));
		const next: { path: string; content: string }[] = [];
		// A note left out for the text budget frees its place for the next one: read again then.
		while (wanted.length > 0 && notes.size <= MAX_EMBEDDED_NOTES) {
			const batch = wanted.splice(0, MAX_EMBEDDED_NOTES + 1 - notes.size);
			const contents = await mapLimited(batch, read);
			for (const [i, found] of batch.entries()) {
				const text = contents[i];
				if (text !== null && chars + text.length > MAX_EMBED_CHARS) {
					overBudget.add(found);
					continue;
				}
				// Gone (null) for good when the reader cannot open it, else until the next level.
				notes.set(found, null);
				if (text === null) continue;
				chars += text.length;
				next.push({ path: found, content: text });
			}
		}
		level = next;
	}
	return { resolved, context: { path, notes } };
}

/**
 * The HTML of a note page for this reader, rendered in the render worker within the page's
 * time limit (decision 0135), and where the note's `targets` go. A note that runs out of time
 * or fails to render shows as plain text; its `targets` are then resolved without it. The
 * folder flags and mounts it reads are those of the moment it starts, after the note's parse.
 * Its jobs hold at most one worker for the reader and go behind other notes' jobs while the
 * note has a job running. A note that runs out of time in a job that reads it alone is
 * remembered for the reader (`RenderBudget`, decision 0145); the page checks that memory first.
 */
export async function noteReaderHtml(
	scope: Scope,
	note: { id: string; path: string; content: string },
	targets: string[],
	words: Omit<RenderWords, 'words'>
): Promise<{ html: string; resolved: Map<string, string | null> }> {
	const reads = new PageReads();
	const person = personOf(scope);
	const budget = new RenderBudget(undefined, { person, note: note.id });
	let context: NoteContext;
	let resolved: Map<string, string | null>;
	try {
		({ context, resolved } = await noteRenderContext(
			scope,
			note.path,
			note.content,
			targets,
			budget,
			{ title: words.title, words: rendererWords(getLocale()), reads }
		));
	} catch (err) {
		if (!isRenderError(err)) throw err;
		logPlainNote(err, note.id);
		return {
			html: plainNoteHtml(note.content, getLocale()),
			resolved: await resolveLinks(scope, note.path, [...new Set(targets)], reads)
		};
	}
	const html = await renderInWorker(note.content, {
		...words,
		context,
		logId: note.id,
		budget
	});
	return { html, resolved };
}
