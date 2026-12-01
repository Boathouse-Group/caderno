import type { NoteContext, RenderWords } from '#lib/markdown/render-data.ts';

/** The work the render worker does, as messages it gets (`render-worker.ts`). */
export type RenderJob =
	| {
			/** The link and embed targets of each note, as the renderer will ask for them. */
			kind: 'targets';
			notes: { path: string; content: string }[];
	  }
	| {
			/** A note's HTML, with what the page learnt about the notes around it. */
			kind: 'render';
			content: string;
			context: NoteContext;
			words: RenderWords;
	  };

export type RenderResult<J extends RenderJob> = J extends { kind: 'targets' }
	? { links: string[]; embeds: string[] }[]
	: string;

/** What the worker sends back: ready once it has loaded, then one answer per job. */
export type WorkerMessage =
	| { ready: true }
	| { id: number; ok: true; result: unknown }
	/** Only the error's name: a message can quote the note. */
	| { id: number; ok: false; error: string };
