/**
 * The browser's render worker (decision 0149): renders notes off the page's main thread, one
 * job at a time. The page's `renderInBrowser` starts it as a module worker from this origin and
 * stops it past its time limit.
 */
import type { WorkerJob, WorkerReply } from './messages.ts';
import { renderJob } from './render-job.ts';

const scope = self as unknown as {
	postMessage(reply: WorkerReply): void;
	addEventListener(type: 'message', listener: (event: MessageEvent<WorkerJob>) => void): void;
};

let queue = Promise.resolve();

scope.addEventListener('message', ({ data: { id, input } }) => {
	queue = queue.then(async () => {
		scope.postMessage({ id, type: 'working' });
		try {
			const rendered = await renderJob(
				input,
				(waiting) => scope.postMessage({ id, type: waiting ? 'loading' : 'working' }),
				(title) => scope.postMessage({ id, type: 'title', title })
			);
			scope.postMessage({ id, type: 'rendered', ...rendered });
		} catch (err) {
			scope.postMessage({ id, type: 'failed', error: err instanceof Error ? err.name : 'Error' });
		}
	});
});
