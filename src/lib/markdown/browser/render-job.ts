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
 * The note's HTML, and its title when the input asks for it. `loading` tells when the worker
 * waits for a part to load, and when it works again: the time limit counts only the work.
 * `onTitle` gets the title as soon as the note's parse gives it, before the render, so a render
 * that runs out of time or fails still has it.
 */
export async function renderJob(
	input: BrowserRenderInput,
	loading: (waiting: boolean) => void = () => {},
	onTitle: (title: string) => void = () => {}
): Promise<RenderedNote> {
	const { content, context, titleOf } = input;
	let words = input.words;
	const languages = new Set<string>();
	let math = false;
	const add = (needs: EngineNeeds) => {
		// Mermaid stays text for the browser to draw.
		for (const language of needs.languages) if (language !== 'mermaid') languages.add(language);
		math ||= needs.math;
	};
	const titlePart = titleOf === undefined ? undefined : await loadTitlePart(loading);
	// Each note is prepared as the render will prepare it, and its tree kept for that render.
	// The embedded notes go first: when the kept trees run out of room, the oldest go.
	for (const [path, note] of context.notes) {
		if (note && path !== context.path)
			add(noteRenderNeeds(note.content, path, { words: words.words }));
	}
	// The note's one parse gives its title and its render.
	const { title, ...needs } = noteRenderNeeds(content, context.path, {
		title: words.title,
		words: words.words,
		readTitle: titlePart && ((parsed) => titlePart.noteTitle(content, titleOf as string, parsed))
	});
	add(needs);
	if (title !== undefined) {
		words = { ...words, title };
		onTitle(title);
	}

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
	// The worker has the page's origin; the server's tests, which call this in Node, have none.
	const origin = globalThis.location?.origin;
	await ensure({ languages, math });
	takeMisses();
	for (let run = 1; ; run++) {
		const html = renderNote(content, { ...contextOptions(context), ...words, origin });
		const missed = takeMisses();
		if (!missed || !(await ensure(missed))) return { html, ...(title !== undefined && { title }) };
		if (run >= MAX_RUNS) throw new RenderIncomplete('a part kept missing');
	}
}

/**
 * The part that reads a text's title (`title.ts`), which loads only when a page asks for a
 * title.
 */
async function loadTitlePart(
	loading: (waiting: boolean) => void
): Promise<typeof import('./title.ts')> {
	loading(true);
	try {
		return await import('./title.ts');
	} catch (err) {
		throw new PartNotLoaded('a part did not load', { cause: err });
	} finally {
		loading(false);
	}
}
