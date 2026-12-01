/**
 * A worker for tests of the render pool (`RenderPool` with `file`). Each job marks itself as
 * started in shared memory, notes its place in the start order, and waits until the test opens
 * its gate, so a test sees which jobs run at once and in which order, without timing anything.
 * A job whose gate is open before it starts runs straight through.
 */
import { parentPort } from 'node:worker_threads';

export interface GateJob {
	kind: 'gate';
	/** The job's number: its gate in `state`. */
	index: number;
	/** Per job: 0 waiting, 1 running, 2 gate open. */
	state: Int32Array;
	/** How many jobs started, then their numbers in the order they started. */
	order: Int32Array;
}

const port = parentPort;
if (port) {
	port.on('message', ({ id, job }: { id: number; job: GateJob }) => {
		const { index, state, order } = job;
		// Running before it shows in the order, so an open gate is never overwritten.
		Atomics.compareExchange(state, index, 0, 1);
		Atomics.store(order, 1 + Atomics.add(order, 0, 1), index);
		Atomics.wait(state, index, 1);
		port.postMessage({ id, ok: true, result: index });
	});
	port.postMessage({ ready: true });
}
