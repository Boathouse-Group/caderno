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

/**
 * Starts a pool in a new Node process and prints the heap limits, in MB: the main thread's
 * before the pool starts a worker and after, and the worker's. The pool's limits come from the
 * LIMITS variable.
 */
const SCRIPT = `
import { getHeapStatistics } from 'node:v8';
import { RenderPool } from ${JSON.stringify(new URL('./pool.ts', import.meta.url).href)};
const mainLimit = () => Math.round(getHeapStatistics().heap_size_limit / 2 ** 20);
const before = mainLimit();
const pool = new RenderPool({
	size: 1,
	resourceLimits: JSON.parse(process.env.LIMITS),
	maxWaitMs: 10_000,
	file: new URL('data:text/javascript,' + encodeURIComponent(${JSON.stringify(PROBE)}))
});
const { result } = await pool.run({ kind: 'targets', notes: [] }, 10_000);
await pool.close();
console.log(JSON.stringify({ before, main: mainLimit(), worker: result }));
`;

interface Limits {
	before: number;
	main: number;
	worker: number;
}

async function limits(
	args: string[],
	nodeOptions = '',
	pool: object = RESOURCE_LIMITS
): Promise<Limits> {
	const { stdout } = await run(
		process.execPath,
		[...args, '--input-type=module', '--eval', SCRIPT],
		{ env: { ...process.env, NODE_OPTIONS: nodeOptions, LIMITS: JSON.stringify(pool) } }
	);
	return JSON.parse(stdout) as Limits;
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
			// The main thread keeps the heap its flags gave it, also after a worker started.
			expect(set.before).toBeGreaterThanOrEqual(1000);
			expect(set.main).toBeGreaterThanOrEqual(set.before);
		}
		const percent = await limits(['--max-old-space-size-percentage=50']);
		expect(percent.worker).toBe(plain.worker);
	}, 30_000);

	it('clears the old-generation flag when the pool sets only that limit', async () => {
		const own = { maxOldGenerationSizeMb: RESOURCE_LIMITS.maxOldGenerationSizeMb };
		const set = await limits(['--max-old-space-size=1000'], '', own);
		expect(set.worker).toBeLessThan(own.maxOldGenerationSizeMb * 1.5);
		expect(set.before).toBeGreaterThanOrEqual(1000);
		expect(set.main).toBeGreaterThanOrEqual(set.before);
	}, 30_000);
});
