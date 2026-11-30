import { noteHref } from '#lib/notes/href.ts';
import {
	MAX_EMBED_CHARS,
	MAX_EMBED_DEPTH,
	noteLinkTargets,
	type EmbeddedNote,
	type RenderOptions
} from '#lib/markdown/render.ts';
import { NoteError, type Scope } from './scope';
import { readNote, resolveLinks } from './workspace';

/** Notes one page reads for its embeds, the note itself aside. */
export const MAX_EMBEDDED_NOTES = 20;

interface Read {
	content: string;
	links: Map<string, string | null>;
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
 * `targets` are resolved too, so the caller gets them in the same map (`resolved`).
 */
export async function noteRenderContext(
	scope: Scope,
	path: string,
	content: string,
	targets: string[] = []
): Promise<{
	resolved: Map<string, string | null>;
	options: Pick<RenderOptions, 'path' | 'resolveLink' | 'embed'>;
}> {
	const read = new Map<string, Read | null>();
	/** Notes read but left out for the text budget: they stay links, and are not read again. */
	const overBudget = new Set<string>();
	let chars = 0;

	async function load(notePath: string, text: string, depth: number, extra: string[] = []) {
		const refs = noteLinkTargets(text, notePath);
		const links = await resolveLinks(scope, notePath, [
			...new Set([...extra, ...refs.links, ...refs.embeds])
		]);
		read.set(notePath, { content: text, links });
		if (depth >= MAX_EMBED_DEPTH) return;
		for (const target of refs.embeds) {
			const embedded = links.get(target);
			if (!embedded || read.has(embedded) || overBudget.has(embedded)) continue;
			if (read.size > MAX_EMBEDDED_NOTES) continue;
			read.set(embedded, null);
			try {
				const note = await readNote(scope, embedded);
				if (chars + note.content.length > MAX_EMBED_CHARS) {
					read.delete(embedded);
					overBudget.add(embedded);
					continue;
				}
				chars += note.content.length;
				await load(embedded, note.content, depth + 1);
			} catch (err) {
				if (!(err instanceof NoteError)) throw err;
			}
		}
	}

	function optionsFor(notePath: string) {
		const links = read.get(notePath)?.links;
		const resolveLink = (target: string) => {
			const found = links?.get(target);
			return found ? noteHref(found) : null;
		};
		const embed = (target: string): EmbeddedNote | null => {
			const found = links?.get(target);
			if (!found) return null;
			const note = read.get(found);
			// Resolved but not read: past the limits (a link), or gone since (missing).
			if (note === null) return null;
			return {
				path: found,
				href: noteHref(found),
				content: note?.content,
				...(note ? optionsFor(found) : { resolveLink: () => null })
			};
		};
		return { path: notePath, resolveLink, embed };
	}

	await load(path, content, 0, targets);
	return {
		resolved: read.get(path)?.links ?? new Map<string, string | null>(),
		options: optionsFor(path)
	};
}
