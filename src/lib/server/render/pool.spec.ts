import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { RESOURCE_LIMITS } from './note-render';

const run = promisify(execFile);

/** A worker that answers each job with its heap limit, in MB. */
const PROBE = `
import { parentPort } from 'node:worker_threads';
import { getHeapStatistics } from 'node:v8';
const limit = () => Math.round(getHeapStatistics().heap_size_limit / 2 ** 20);
parentPort.on('message', ({ id }) => parentPort.postMessage({ id, ok: true, result: limit() }));
parentPort.postMessage({ ready: true });
`;

/** Starts the app's pool in a new Node process and prints both heap limits, in MB. */
const SCRIPT = `
import { getHeapStatistics } from 'node:v8';
import { RenderPool } from ${JSON.stringify(new URL('./pool.ts', import.meta.url).href)};
const pool = new RenderPool({
	size: 1,
	resourceLimits: ${JSON.stringify(RESOURCE_LIMITS)},
	maxWaitMs: 10_000,
	file: new URL('data:text/javascript,' + encodeURIComponent(${JSON.stringify(PROBE)}))
});
const { result } = await pool.run({ kind: 'targets', notes: [] }, 10_000);
await pool.close();
const main = Math.round(getHeapStatistics().heap_size_limit / 2 ** 20);
console.log(JSON.stringify({ main, worker: result }));
`;

async function limits(args: string[], nodeOptions = ''): Promise<{ main: number; worker: number }> {
	const { stdout } = await run(
		process.execPath,
		[...args, '--input-type=module', '--eval', SCRIPT],
		{ env: { ...process.env, NODE_OPTIONS: nodeOptions } }
	);
	return JSON.parse(stdout) as { main: number; worker: number };
}

describe('the render pool', () => {
	it('keeps its heap limits per worker when the process sets its own heap size', async () => {
		// V8 adds a share of the young generation to the old generation's limit.
		const bound = RESOURCE_LIMITS.maxOldGenerationSizeMb * 1.25;
		const plain = await limits([]);
		expect(plain.worker).toBeLessThan(bound);
		const flags = '--max-old-space-size=1000 --max-semi-space-size=64';
		for (const set of [
			await limits(flags.split(' ')),
			await limits([], flags),
			await limits(['--max-heap-size=1200'])
		]) {
			expect(set.worker).toBe(plain.worker);
			// The main thread keeps the heap its flags gave it.
			expect(set.main).toBeGreaterThanOrEqual(1000);
		}
	}, 30_000);
});
