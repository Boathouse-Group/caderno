/**
 * One render in the browser's render worker (decision 0149): the server's `renderNote` on what
 * the server sends, with KaTeX and Prism loaded for what the note needs.
 */
import { noteRenderNeeds, renderNote, useEngines } from '../render-core.ts';
import { contextOptions, type NoteContext, type RenderWords } from '../render-data.ts';
import { browserEngines, lacks, load, takeMisses, type EngineNeeds } from './engines.ts';

useEngines(browserEngines);

/**
 * What the server sends for a note, as for its own render job: the note's markdown, where each
 * link of it and of its embedded notes goes for this reader, the embedded notes this reader can
 * open, and the page's words in the reader's language.
 */
export interface BrowserRenderInput {
	content: string;
	context: NoteContext;
	words: RenderWords;
	/**
	 * The path whose file name is the title of a text that gives none: the render then also
	 * gives the text's title. Set by the page, never sent by the server.
	 */
	titleOf?: string;
}

/** A rendered note: its HTML, and its title when the input asked for it (`titleOf`). */
export interface RenderedNote {
	html: string;
	title?: string;
}

/** Renders after a render that lacked a part, at most: then the render fails. */
const MAX_RUNS = 4;

export class RenderIncomplete extends Error {
	name = 'RenderIncomplete';
}

/** A part the note needs (KaTeX, Prism or a language) did not load. */
export class PartNotLoaded extends Error {
	name = 'PartNotLoaded';
}

/**
 * The note's HTML. `loading` tells when the worker waits for a part to load, and when it works
 * again: the time limit counts only the work.
 */
export async function renderInput(
	input: BrowserRenderInput,
	loading: (waiting: boolean) => void = () => {}
): Promise<string> {
	const { content, context, words } = input;
	const languages = new Set<string>();
	let math = false;
	const add = (needs: EngineNeeds) => {
		// Mermaid stays text for the browser to draw.
		for (const language of needs.languages) if (language !== 'mermaid') languages.add(language);
		math ||= needs.math;
	};
	// Each note is prepared as the render will prepare it, and its tree kept for that render.
	// The embedded notes go first: when the kept trees run out of room, the oldest go.
	for (const [path, note] of context.notes) {
		if (note && path !== context.path)
			add(noteRenderNeeds(note.content, path, { words: words.words }));
	}
	add(noteRenderNeeds(content, context.path, { title: words.title, words: words.words }));

	const ensure = async (needs: EngineNeeds) => {
		if (!lacks(needs)) return false;
		loading(true);
		try {
			return await load(needs);
		} catch (err) {
			throw new PartNotLoaded('a part did not load', { cause: err });
		} finally {
			loading(false);
		}
	};
	await ensure({ languages, math });
	takeMisses();
	for (let run = 1; ; run++) {
		const html = renderNote(content, { ...contextOptions(context), ...words });
		const missed = takeMisses();
		if (!missed || !(await ensure(missed))) return html;
		if (run >= MAX_RUNS) throw new RenderIncomplete('a part kept missing');
	}
}

/** The note's HTML, and its title when the input asks for it. */
export async function renderJob(
	input: BrowserRenderInput,
	loading: (waiting: boolean) => void = () => {}
): Promise<RenderedNote> {
	const html = await renderInput(input, loading);
	if (input.titleOf === undefined) return { html };
	return { html, title: await noteTitle(input.content, input.titleOf, loading) };
}

/**
 * The title the server's parse of a write gives this text (`title.ts`), from a part that loads
 * only when a page asks for a title.
 */
async function noteTitle(
	content: string,
	path: string,
	loading: (waiting: boolean) => void
): Promise<string> {
	loading(true);
	let part: typeof import('./title.ts');
	try {
		part = await import('./title.ts');
	} catch (err) {
		throw new PartNotLoaded('a part did not load', { cause: err });
	} finally {
		loading(false);
	}
	return part.noteTitle(content, path);
}
