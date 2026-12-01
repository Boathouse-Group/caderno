/**
 * The render worker (decision 0135): renders notes away from the server's event loop, so that
 * no note, however slow to render, holds up other requests. It runs as it is under Node in
 * development and tests, and as `render-worker.js` beside the server in a build (vite.config.ts).
 * It imports only the renderer, which needs nothing from Vite or SvelteKit.
 */
import { parentPort } from 'node:worker_threads';
import { noteLinkTargets, renderNote } from '#lib/markdown/render.ts';
import { contextOptions } from '#lib/markdown/render-data.ts';
import type { RenderJob, WorkerMessage } from './jobs.ts';

function run(job: RenderJob): unknown {
	if (job.kind === 'targets') {
		return job.notes.map((note) =>
			noteLinkTargets(note.content, note.path, { title: note.title, words: job.words })
		);
	}
	return renderNote(job.content, { ...contextOptions(job.context), ...job.words });
}

const port = parentPort;
if (port) {
	port.on('message', ({ id, job }: { id: number; job: RenderJob }) => {
		let message: WorkerMessage;
		try {
			message = { id, ok: true, result: run(job) };
		} catch (err) {
			message = { id, ok: false, error: err instanceof Error ? err.name : 'Error' };
		}
		port.postMessage(message);
	});
	port.postMessage({ ready: true } satisfies WorkerMessage);
}
