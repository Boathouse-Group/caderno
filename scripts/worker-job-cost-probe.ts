/**
 * The worker side of `worker-job-cost.ts`: runs render jobs as the render worker does
 * (`runJob`), and times each one from inside the thread, with the garbage collection it
 * caused. It can also take a CPU profile of its jobs. Not used by the app.
 */
import { Session } from 'node:inspector/promises';
import { PerformanceObserver, performance } from 'node:perf_hooks';
import { getHeapStatistics } from 'node:v8';
import { parentPort, type MessagePort } from 'node:worker_threads';
import type { RenderJob } from '../src/lib/server/render/jobs.ts';
import { runJob } from '../src/lib/server/render/run-job.ts';

export type ProbeRequest =
	| { cmd: 'job'; job: RenderJob; sentAt: number }
	| { cmd: 'profile-start' }
	| { cmd: 'profile-stop' }
	| { cmd: 'gc' };

export interface ProbeTiming {
	/** Absolute times (`timeOrigin + now`), comparable across threads. */
	receivedAt: number;
	sentBackAt: number;
	runMs: number;
	/** The heap V8 holds for this thread after the job, in MB. */
	heapMb: number;
}

export interface GcEntry {
	/** Absolute start time. */
	start: number;
	ms: number;
	/** `minor` (scavenge), `major` (mark-compact) or `other`. */
	kind: string;
}

const now = () => performance.timeOrigin + performance.now();
const gcEntries: GcEntry[] = [];
new PerformanceObserver((list) => {
	for (const entry of list.getEntries()) {
		const kind = (entry as unknown as { detail?: { kind?: number } }).detail?.kind;
		gcEntries.push({
			start: performance.timeOrigin + entry.startTime,
			ms: entry.duration,
			kind: kind === 1 ? 'minor' : kind === 4 ? 'major' : 'other'
		});
	}
}).observe({ entryTypes: ['gc'] });

const session = new Session();

async function answer(port: MessagePort, request: ProbeRequest): Promise<void> {
	switch (request.cmd) {
		case 'job': {
			const receivedAt = now();
			const start = performance.now();
			const result = runJob(request.job);
			const runMs = performance.now() - start;
			const heapMb = getHeapStatistics().total_heap_size / 2 ** 20;
			const sentBackAt = now();
			port.postMessage({
				result,
				timing: { receivedAt, sentBackAt, runMs, heapMb } satisfies ProbeTiming,
				sentAt: request.sentAt
			});
			return;
		}
		case 'profile-start':
			session.connect();
			await session.post('Profiler.enable');
			await session.post('Profiler.setSamplingInterval', { interval: 100 });
			await session.post('Profiler.start');
			port.postMessage({ ok: true });
			return;
		case 'profile-stop': {
			const { profile } = await session.post('Profiler.stop');
			session.disconnect();
			port.postMessage({ profile });
			return;
		}
		case 'gc':
			// The observer delivers its entries after the tick that saw them.
			await new Promise((resolve) => setTimeout(resolve, 50));
			port.postMessage({ gc: gcEntries.splice(0), heap: getHeapStatistics() });
			return;
	}
}

const port = parentPort;
if (port) {
	// A failure is an unhandled rejection, which ends the worker and reaches the script.
	port.on('message', (request: ProbeRequest) => void answer(port, request));
	port.postMessage({ ready: true });
}
