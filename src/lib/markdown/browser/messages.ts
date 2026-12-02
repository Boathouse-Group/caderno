import type { BrowserRenderInput } from './render-job.ts';

/** A job for the browser's render worker. */
export interface WorkerJob {
	id: number;
	input: BrowserRenderInput;
}

/**
 * What the worker says about a job: it works on it, it waits for a part to load (the time limit
 * then pauses), it rendered it, or the render failed (only the error's name: a message can
 * quote the note).
 */
export type WorkerReply =
	| { id: number; type: 'working' }
	| { id: number; type: 'loading' }
	| { id: number; type: 'rendered'; html: string; title?: string }
	| { id: number; type: 'failed'; error: string };
