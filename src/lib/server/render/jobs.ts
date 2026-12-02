import type { NoteParse } from '#lib/markdown/page-meta.ts';

/**
 * The work the server's worker does, as messages it gets (`render-worker.ts`). Pages render
 * their notes in the reader's browser (decisions 0150 and 0151), so the server's worker only
 * reads notes.
 */
export type RenderJob =
	| {
			/** The link and embed targets of each note, as the renderer will ask for them. */
			kind: 'targets';
			/** `title` is the page's, for the note it shows. */
			notes: { path: string; content: string; title?: string }[];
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
	: NoteParse;

/** What the worker sends back: ready once it has loaded, then one answer per job. */
export type WorkerMessage =
	| { ready: true }
	| { id: number; ok: true; result: unknown }
	/** Only the error's name: a message can quote the note. */
	| { id: number; ok: false; error: string };
