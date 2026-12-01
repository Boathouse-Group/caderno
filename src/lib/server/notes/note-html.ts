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
import { readNote, resolveLinks } from './workspace';

/** Notes one page reads for its embeds, the note itself aside. */
export const MAX_EMBEDDED_NOTES = 20;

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
 * embeds: the notes a level embeds are read in the order the level names them.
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
	page: { title?: string; words?: RendererWords } = {}
): Promise<{ resolved: Map<string, string | null>; context: NoteContext }> {
	const notes = new Map<string, ReadNote | null>();
	let resolved = new Map<string, string | null>();
	/** Notes read but left out for the text budget: they stay links, and are not read again. */
	const overBudget = new Set<string>();
	let chars = 0;

	let level: { path: string; content: string; title?: string }[] = [
		{ path, content, title: page.title }
	];
	for (let depth = 0; level.length > 0; depth++) {
		const refs = await budget.run({ kind: 'targets', notes: level, words: page.words });
		const next: { path: string; content: string }[] = [];
		const embedded: { from: Map<string, string | null>; targets: string[] }[] = [];
		for (const [i, note] of level.entries()) {
			const extra = depth === 0 ? targets : [];
			const links = await resolveLinks(scope, note.path, [
				...new Set([...extra, ...refs[i].links, ...refs[i].embeds])
			]);
			if (depth === 0) resolved = links;
			notes.set(note.path, {
				content: note.content,
				links: new Map([...links].map(([target, found]) => [target, targetOf(found)]))
			});
			embedded.push({ from: links, targets: refs[i].embeds });
		}
		if (depth >= MAX_EMBED_DEPTH) break;
		for (const { from, targets: embeds } of embedded) {
			for (const target of embeds) {
				const found = from.get(target);
				if (!found || notes.has(found) || overBudget.has(found)) continue;
				if (notes.size > MAX_EMBEDDED_NOTES) continue;
				// Gone (null) until it is read.
				notes.set(found, null);
				try {
					const note = await readNote(scope, found);
					if (chars + note.content.length > MAX_EMBED_CHARS) {
						notes.delete(found);
						overBudget.add(found);
						continue;
					}
					chars += note.content.length;
					next.push({ path: found, content: note.content });
				} catch (err) {
					if (!(err instanceof NoteError)) throw err;
				}
			}
		}
		level = next;
	}
	return { resolved, context: { path, notes } };
}

/**
 * The HTML of a note page for this reader, rendered in the render worker within the page's
 * time limit (decision 0135), and where the note's `targets` go. A note that runs out of time
 * or fails to render shows as plain text; its `targets` are then resolved without it.
 */
export async function noteReaderHtml(
	scope: Scope,
	note: { id: string; path: string; content: string },
	targets: string[],
	words: Omit<RenderWords, 'words'>
): Promise<{ html: string; resolved: Map<string, string | null> }> {
	const budget = new RenderBudget(undefined, personOf(scope));
	let context: NoteContext;
	let resolved: Map<string, string | null>;
	try {
		({ context, resolved } = await noteRenderContext(
			scope,
			note.path,
			note.content,
			targets,
			budget,
			{ title: words.title, words: rendererWords(getLocale()) }
		));
	} catch (err) {
		if (!isRenderError(err)) throw err;
		logPlainNote(err, note.id);
		return {
			html: plainNoteHtml(note.content, getLocale()),
			resolved: await resolveLinks(scope, note.path, [...new Set(targets)])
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
