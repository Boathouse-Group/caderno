/**
 * The render worker (decisions 0135, 0138 and 0151): parses notes and lists their targets away
 * from the server's event loop, so that no note, however slow to read, holds up other requests. It runs as it is
 * under Node in development and tests, and as `render-worker.js` beside the server in a build
 * (vite.config.ts). It imports only the markdown modules, which need nothing from Vite or
 * SvelteKit.
 */
import { parentPort } from 'node:worker_threads';
import type { RenderJob, WorkerMessage } from './jobs.ts';
import { runJob } from './run-job.ts';

const port = parentPort;
if (port) {
	port.on('message', ({ id, job }: { id: number; job: RenderJob }) => {
		let message: WorkerMessage;
		try {
			message = { id, ok: true, result: runJob(job) };
		} catch (err) {
			message = { id, ok: false, error: err instanceof Error ? err.name : 'Error' };
		}
		port.postMessage(message);
	});
	port.postMessage({ ready: true } satisfies WorkerMessage);
}
