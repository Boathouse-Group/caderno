import type { EmbeddedNote, RendererWords, RenderOptions } from './render.ts';

/**
 * What the renderer needs to know about the notes around the one it shows, as plain data, so
 * that it can cross into the render worker (functions cannot): the server resolves the links
 * and reads the embedded notes, the worker renders.
 */

/** A note a link target opens: its path and the href of its page. */
export interface LinkTarget {
	path: string;
	href: string;
}

/** A note the page read: its text, and where each of its link and embed targets goes. */
export interface ReadNote {
	content: string;
	/** Target to note, or null when the reader can open none. */
	links: Map<string, LinkTarget | null>;
}

export interface NoteContext {
	/** The path of the note shown, absent for a page without a note around it (a skill). */
	path?: string;
	/**
	 * Every note the page read, the shown one included. Null: an embedded note resolved but
	 * not readable since (gone), which shows as a missing link. A resolved note that is not in
	 * the map was left out by the limits, and shows as a link.
	 */
	notes: Map<string, ReadNote | null>;
}

/** The words of the page, in the reader's language. */
export interface RenderWords {
	/** The title the page shows above the note. */
	title?: string;
	missingLabel?: string;
	words: RendererWords;
}

/** A page without a note around it (a skill, a version): links and embeds lead nowhere. */
export const NO_CONTEXT: NoteContext = { notes: new Map() };

/**
 * The renderer's options for `context`: each link resolves from the note it is written in,
 * and each embed shows a note the page read, with the same rules from its own place.
 */
export function contextOptions(
	context: NoteContext
): Pick<RenderOptions, 'path' | 'resolveLink' | 'embed'> {
	const { notes } = context;
	function optionsFor(notePath: string | undefined) {
		const links = notePath === undefined ? undefined : notes.get(notePath)?.links;
		const resolveLink = (target: string) => links?.get(target)?.href ?? null;
		const embed = (target: string): EmbeddedNote | null => {
			const found = links?.get(target);
			if (!found) return null;
			const note = notes.get(found.path);
			// Resolved but not read: past the limits (a link), or gone since (missing).
			if (note === null) return null;
			return {
				...(note ? optionsFor(found.path) : { resolveLink: () => null }),
				path: found.path,
				href: found.href,
				content: note?.content
			};
		};
		return { path: notePath, resolveLink, embed };
	}
	return optionsFor(context.path);
}
