import type { NoteParse } from '#lib/markdown/page-meta.ts';
import type { NoteContext, RenderWords } from '#lib/markdown/render-data.ts';
import type { RendererWords } from '#lib/markdown/render.ts';

/** The work the render worker does, as messages it gets (`render-worker.ts`). */
export type RenderJob =
	| {
			/** The link and embed targets of each note, as the renderer will ask for them. */
			kind: 'targets';
			/** `title` is the page's, for the note it shows. */
			notes: { path: string; content: string; title?: string }[];
			/**
			 * The page's words. With them the worker prepares each note as the render will, and
			 * keeps the tree for it, so the note is parsed once per page.
			 */
			words?: RendererWords;
	  }
	| {
			/** A note's HTML, with what the page learnt about the notes around it. */
			kind: 'render';
			content: string;
			context: NoteContext;
			words: RenderWords;
	  }
	| {
			/** A note's front matter, tags, links, headings and title (`analyzeNote`). */
			kind: 'analyze';
			path: string;
			content: string;
			/** Also the note's plain text from the same parse, for search excerpts (`plainText`). */
			plainText?: boolean;
			/**
			 * Also the link and embed targets its render asks for (`noteTargetParts`), to store, when
			 * the analysis took less than half of the job's `timeLimitMs`; else none.
			 */
			targets?: { timeLimitMs: number };
	  };

export type RenderResult<J extends RenderJob> = J extends { kind: 'targets' }
	? { links: string[]; embeds: string[] }[]
	: J extends { kind: 'analyze' }
		? NoteParse
		: string;

/** What the worker sends back: ready once it has loaded, then one answer per job. */
export type WorkerMessage =
	| { ready: true }
	| { id: number; ok: true; result: unknown }
	/** Only the error's name: a message can quote the note. */
	| { id: number; ok: false; error: string };
