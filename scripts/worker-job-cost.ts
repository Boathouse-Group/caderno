/**
 * What a job of the render worker costs in a worker against the main thread (decision 0144).
 * It runs the note page's two jobs (targets, then render) on one generated note, in the main
 * thread, through the real pool, and in a probe worker that times each job from inside and
 * counts its garbage collection. With `--profile` it also takes a CPU profile of each targets
 * job, in the main thread and in the worker, and compares where the time goes.
 *
 * It is not part of the test suite. Run it alone on the machine, with nothing else heavy:
 *
 *   node scripts/worker-job-cost.ts [--size 250000] [--runs 40] [--warmup 15] [--profile]
 *     [--old 384] [--young 32] [--only main,pool,probe,probe:<old>:<young>]
 *
 * `probe` uses the pool's limits (`--old`, `--young`); `probe:<old>:<young>` its own, in MB,
 * either one empty for V8's default (`probe::` has no limits).
 *
 * The first `pool` or limited `probe` variant clears the process's V8 heap flags for the rest
 * of the run (`clearHeapFlags`), so a later `probe::` measures V8's default heap, not the flags'.
 * The default `--only` runs `main` twice, first and last, with the same limits both times, so
 * a difference between the two shows the drift of the run (its noise and its order).
 */
import { Session } from 'node:inspector/promises';
import { PerformanceObserver, performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';
import { getHeapStatistics, serialize } from 'node:v8';
import { Worker, type ResourceLimits } from 'node:worker_threads';
import { mixedNote } from '../src/lib/markdown/mixed-note.ts';
import type { RendererWords } from '../src/lib/markdown/render.ts';
import type { LinkTarget, NoteContext } from '../src/lib/markdown/render-data.ts';
import type { RenderJob } from '../src/lib/server/render/jobs.ts';
import { clearHeapFlags, RenderPool } from '../src/lib/server/render/pool.ts';
import { runJob } from '../src/lib/server/render/run-job.ts';
import type { GcEntry, ProbeRequest, ProbeTiming } from './worker-job-cost-probe.ts';

const { values: args } = parseArgs({
	options: {
		size: { type: 'string', default: '250000' },
		runs: { type: 'string', default: '40' },
		warmup: { type: 'string', default: '15' },
		profile: { type: 'boolean', default: false },
		old: { type: 'string', default: '384' },
		young: { type: 'string', default: '32' },
		only: { type: 'string', default: 'main,pool,probe,probe::,main' }
	}
});
const size = Number(args.size);
const runs = Number(args.runs);
const warmup = Number(args.warmup);
/** The pool's limits (`RESOURCE_LIMITS` in `src/lib/server/render/note-render.ts`). */
const limits: ResourceLimits = {
	maxOldGenerationSizeMb: Number(args.old),
	maxYoungGenerationSizeMb: Number(args.young)
};

/** The renderer's English words; the script cannot load the translations. */
const words: RendererWords = {
	imageHidden: 'Image hidden',
	imageOpen: 'Open image from {host}',
	newTab: 'opens in a new tab',
	queryHidden: 'Query not shown',
	footnotes: 'Footnotes',
	footnoteBack: 'Back to reference {n}'
};
const path = 'Notes/Here.md';
const title = 'Mixed note';
const note = mixedNote(size);

const targetsJob: RenderJob = { kind: 'targets', notes: [{ path, content: note, title }], words };
/** The render job a page sends after its targets: every target but `Missing` opens a note. */
function renderJobFor(): RenderJob {
	const [refs] = runJob(targetsJob as Extract<RenderJob, { kind: 'targets' }>);
	runJob({ kind: 'render', content: '', context: { notes: new Map() }, words: { words } });
	const links = new Map<string, LinkTarget | null>();
	for (const target of [...refs.links, ...refs.embeds]) {
		links.set(
			target,
			target.startsWith('Missing') ? null : { path: `${target}.md`, href: `/notes/${target}` }
		);
	}
	const context: NoteContext = { path, notes: new Map([[path, { content: note, links }]]) };
	return { kind: 'render', content: note, context, words: { title, words } };
}

const now = () => performance.timeOrigin + performance.now();
const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const median = (values: number[]) => {
	const sorted = [...values].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const fmt = (ms: number) => ms.toFixed(1).padStart(7);

interface Sample {
	/** Wall time the caller sees, from the send to the answer. */
	total: number;
	/** The job alone, timed in the thread that runs it. */
	run: number;
	/** From the send to the start of the job, and from its end to the answer. */
	inMs: number;
	outMs: number;
	gcMinor: number;
	gcMajor: number;
	/** How many full collections (mark-compact) ended inside the job. */
	gcMajorCount: number;
	window: [number, number];
	/** The heap V8 holds for the thread after the job, in MB; absent through the pool. */
	heapMb?: number;
}

interface Series {
	name: string;
	targets: Sample[];
	render: Sample[];
	heapLimitMb?: number;
}

function sample(total: number, run: number, window: [number, number], heapMb?: number): Sample {
	return { total, run, inMs: 0, outMs: 0, gcMinor: 0, gcMajor: 0, gcMajorCount: 0, window, heapMb };
}

const heapMb = () => getHeapStatistics().total_heap_size / 2 ** 20;

/** Adds each garbage collection to the job whose run it fell in. */
function attributeGc(series: Series, gc: GcEntry[]): void {
	const all = [...series.targets, ...series.render];
	for (const entry of gc) {
		const job = all.find((s) => entry.start >= s.window[0] && entry.start <= s.window[1]);
		if (!job) continue;
		if (entry.kind === 'major') {
			job.gcMajor += entry.ms;
			job.gcMajorCount++;
		} else job.gcMinor += entry.ms;
	}
}

const mainGc: GcEntry[] = [];
new PerformanceObserver((list) => {
	for (const entry of list.getEntries()) {
		const kind = (entry as unknown as { detail?: { kind?: number } }).detail?.kind;
		mainGc.push({
			start: performance.timeOrigin + entry.startTime,
			ms: entry.duration,
			kind: kind === 1 ? 'minor' : kind === 4 ? 'major' : 'other'
		});
	}
}).observe({ entryTypes: ['gc'] });

const renderJob = renderJobFor();

/** The two jobs of a page, on this thread. */
async function onMainThread(name: string): Promise<Series> {
	const series: Series = { name, targets: [], render: [] };
	mainGc.length = 0;
	for (let i = 0; i < warmup + runs; i++) {
		const t0 = now();
		runJob(targetsJob);
		const t1 = now();
		const h1 = heapMb();
		const t2 = now();
		runJob(renderJob);
		const t3 = now();
		series.targets.push(sample(t1 - t0, t1 - t0, [t0, t1], h1));
		series.render.push(sample(t3 - t2, t3 - t2, [t2, t3], heapMb()));
		await tick(1);
	}
	await tick(50);
	attributeGc(series, mainGc.splice(0));
	series.heapLimitMb = Math.round(getHeapStatistics().heap_size_limit / 2 ** 20);
	return series;
}

/** The two jobs of a page through the app's pool, with one worker and the given limits. */
async function throughPool(name: string): Promise<Series> {
	const pool = new RenderPool({ size: 1, resourceLimits: limits, maxWaitMs: 60_000 });
	const series: Series = { name, targets: [], render: [] };
	try {
		// Loads the worker before the first timed job, as a server that already served a page.
		await pool.run({ kind: 'analyze', path: 'a.md', content: '' }, 60_000);
		for (let i = 0; i < warmup + runs; i++) {
			const t0 = now();
			const a = await pool.run(targetsJob, 60_000);
			const t1 = now();
			const b = await pool.run(renderJob, 60_000);
			const t2 = now();
			series.targets.push(sample(t1 - t0, a.ms, [t0, t1]));
			series.render.push(sample(t2 - t1, b.ms, [t1, t2]));
			await tick(1);
		}
	} finally {
		await pool.close();
	}
	return series;
}

class Probe {
	readonly worker: Worker;
	#waiting: ((value: unknown) => void)[] = [];

	constructor(resourceLimits?: ResourceLimits) {
		// As the pool does, so that a heap flag of this process does not override the limits.
		if (resourceLimits) clearHeapFlags(resourceLimits);
		this.worker = new Worker(new URL('./worker-job-cost-probe.ts', import.meta.url), {
			resourceLimits,
			env: {}
		});
		this.worker.on('message', (message) => this.#waiting.shift()?.(message));
		this.worker.on('error', (err) => {
			throw err;
		});
	}

	next<T>(): Promise<T> {
		return new Promise((resolve) => this.#waiting.push(resolve as (value: unknown) => void));
	}

	async ask<T>(request: ProbeRequest): Promise<T> {
		const answer = this.next<T>();
		this.worker.postMessage(request);
		return answer;
	}

	async job(job: RenderJob): Promise<Sample> {
		const answer = this.next<{ timing: ProbeTiming }>();
		const sentAt = now();
		this.worker.postMessage({ cmd: 'job', job, sentAt } satisfies ProbeRequest);
		const { timing } = await answer;
		const doneAt = now();
		return {
			total: doneAt - sentAt,
			run: timing.runMs,
			inMs: timing.receivedAt - sentAt,
			outMs: doneAt - timing.sentBackAt,
			gcMinor: 0,
			gcMajor: 0,
			gcMajorCount: 0,
			window: [timing.receivedAt, timing.sentBackAt],
			heapMb: timing.heapMb
		};
	}
}

/** The two jobs of a page in a probe worker that times them from inside. */
async function inProbe(name: string, resourceLimits?: ResourceLimits): Promise<Series> {
	const probe = new Probe(resourceLimits);
	await probe.next();
	const series: Series = { name, targets: [], render: [] };
	try {
		for (let i = 0; i < warmup + runs; i++) {
			series.targets.push(await probe.job(targetsJob));
			series.render.push(await probe.job(renderJob));
			await tick(1);
		}
		const { gc, heap } = await probe.ask<{
			gc: GcEntry[];
			heap: { heap_size_limit: number };
		}>({ cmd: 'gc' });
		attributeGc(series, gc);
		series.heapLimitMb = Math.round(heap.heap_size_limit / 2 ** 20);
	} finally {
		await probe.worker.terminate();
	}
	return series;
}

function report(series: Series[]): void {
	console.log(
		`\nMedians of ${runs} pages after ${warmup} pages of warm-up, ms. "run" is the job alone,` +
			` timed in its thread; "in" and "out" the trip to and from the worker; gc the` +
			` collections inside the job.`
	);
	for (const kind of ['targets', 'render'] as const) {
		console.log(`\n${kind} job`);
		console.log(
			'variant                         total     run      in     out  gc-min  gc-maj  maj/job' +
				'   first  limit-MB  peak-MB'
		);
		for (const s of series) {
			const timed = s[kind].slice(warmup);
			const m = (pick: (x: Sample) => number) => fmt(median(timed.map(pick)));
			const peak = Math.max(...s.targets.concat(s.render).map((x) => x.heapMb ?? 0));
			const majors = timed.reduce((sum, x) => sum + x.gcMajorCount, 0) / timed.length;
			console.log(
				`${s.name.padEnd(28)} ${m((x) => x.total)} ${m((x) => x.run)} ${m((x) => x.inMs)} ` +
					`${m((x) => x.outMs)} ${m((x) => x.gcMinor)} ${m((x) => x.gcMajor)} ` +
					`${majors.toFixed(2).padStart(8)} ` +
					`${fmt(s[kind][0].total)} ${String(s.heapLimitMb ?? '').padStart(9)}` +
					` ${peak ? fmt(peak) : ''}`
			);
		}
	}
	console.log('\nWarm-up: targets job, run alone, by page (1 to 10, then the median of 11 to 20)');
	for (const s of series) {
		const r = s.targets.map((x) => x.run);
		console.log(
			`${s.name.padEnd(28)} ${r.slice(0, 10).map(fmt).join('')} | ${fmt(median(r.slice(10, 20)))}`
		);
	}
}

function cloneCost(): void {
	const time = (run: () => void) => {
		const all: number[] = [];
		for (let i = 0; i < 30; i++) {
			const start = performance.now();
			run();
			all.push(performance.now() - start);
		}
		return median(all.slice(5));
	};
	const targetsResult = runJob(targetsJob);
	const html = runJob(renderJob);
	console.log('\nStructured clone in the main thread (serialise and deserialise), median of 25');
	for (const [name, value] of [
		['targets job', targetsJob],
		['targets result', targetsResult],
		['render job', renderJob],
		['render result', html]
	] as const) {
		console.log(
			`${name.padEnd(16)} ${String(serialize(value).length).padStart(9)} bytes ${fmt(time(() => structuredClone(value)))} ms`
		);
	}
}

interface CpuProfile {
	nodes: {
		id: number;
		callFrame: { functionName: string; url: string; lineNumber: number };
	}[];
	samples: number[];
	timeDeltas: number[];
}

/** Self time per bucket (a package, a source file, or V8's own entries), in ms. */
function selfTime(profile: CpuProfile, by: 'bucket' | 'function'): Map<string, number> {
	const frames = new Map(profile.nodes.map((n) => [n.id, n.callFrame]));
	const out = new Map<string, number>();
	for (let i = 0; i < profile.samples.length; i++) {
		const frame = frames.get(profile.samples[i]);
		const ms = (profile.timeDeltas[i + 1] ?? 0) / 1000;
		if (!frame) continue;
		const url = frame.url;
		let bucket: string;
		if (!url) bucket = frame.functionName.startsWith('(') ? frame.functionName : '(builtin)';
		else if (url.includes('node_modules/')) {
			const rest = url.slice(url.lastIndexOf('node_modules/') + 'node_modules/'.length);
			const parts = rest.split('/');
			bucket = parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
		} else if (url.includes('/src/')) bucket = url.slice(url.indexOf('/src/') + 1);
		else bucket = url.startsWith('node:') ? '(node)' : url;
		const file = url.slice(url.lastIndexOf('/') + 1);
		const key =
			by === 'bucket'
				? bucket
				: `${frame.functionName || '(anonymous)'} ${bucket}/${file}:${frame.lineNumber}`;
		out.set(key, (out.get(key) ?? 0) + ms);
	}
	return out;
}

function addTo(total: Map<string, number>, part: Map<string, number>): void {
	for (const [key, ms] of part) total.set(key, (total.get(key) ?? 0) + ms);
}

/** A CPU profile of each targets job of `runs` pages, in the main thread and in the worker. */
async function profiles(): Promise<void> {
	const session = new Session();
	session.connect();
	await session.post('Profiler.enable');
	await session.post('Profiler.setSamplingInterval', { interval: 100 });
	const sums = {
		main: { bucket: new Map<string, number>(), function: new Map<string, number>() },
		worker: { bucket: new Map<string, number>(), function: new Map<string, number>() }
	};
	for (let i = 0; i < warmup; i++) {
		runJob(targetsJob);
		runJob(renderJob);
	}
	for (let i = 0; i < runs; i++) {
		await session.post('Profiler.start');
		runJob(targetsJob);
		const { profile } = await session.post('Profiler.stop');
		addTo(sums.main.bucket, selfTime(profile as CpuProfile, 'bucket'));
		addTo(sums.main.function, selfTime(profile as CpuProfile, 'function'));
		runJob(renderJob);
	}
	session.disconnect();

	const probe = new Probe(limits);
	await probe.next();
	try {
		for (let i = 0; i < warmup; i++) {
			await probe.job(targetsJob);
			await probe.job(renderJob);
		}
		for (let i = 0; i < runs; i++) {
			await probe.ask({ cmd: 'profile-start' });
			await probe.job(targetsJob);
			const { profile } = await probe.ask<{ profile: CpuProfile }>({ cmd: 'profile-stop' });
			addTo(sums.worker.bucket, selfTime(profile, 'bucket'));
			addTo(sums.worker.function, selfTime(profile, 'function'));
			await probe.job(renderJob);
		}
	} finally {
		await probe.worker.terminate();
	}

	for (const by of ['bucket', 'function'] as const) {
		const keys = new Set([...sums.main[by].keys(), ...sums.worker[by].keys()]);
		const rows = [...keys].map((key) => {
			const main = (sums.main[by].get(key) ?? 0) / runs;
			const worker = (sums.worker[by].get(key) ?? 0) / runs;
			return { key, main, worker, diff: worker - main };
		});
		const total = rows.reduce(
			(acc, r) => ({ main: acc.main + r.main, worker: acc.worker + r.worker }),
			{ main: 0, worker: 0 }
		);
		console.log(
			`\nCPU profile of the targets job, self time per job by ${by}, mean of ${runs} jobs, ms` +
				` (all samples: main ${total.main.toFixed(1)}, worker ${total.worker.toFixed(1)})`
		);
		console.log('   main  worker    diff  where');
		for (const r of rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 15)) {
			console.log(`${fmt(r.main)} ${fmt(r.worker)} ${fmt(r.diff)}  ${r.key}`);
		}
	}
}

console.log(
	`Note of ${note.length} characters; worker limits: old ${limits.maxOldGenerationSizeMb} MB,` +
		` young ${limits.maxYoungGenerationSizeMb} MB; Node ${process.version}`
);
const series: Series[] = [];
for (const variant of String(args.only).split(',')) {
	if (variant === 'main') series.push(await onMainThread('main thread'));
	else if (variant === 'pool') series.push(await throughPool('pool (app worker)'));
	else if (variant === 'probe') series.push(await inProbe('probe, pool limits', limits));
	else if (variant.startsWith('probe:')) {
		// probe:<old>:<young>, either empty for V8's default.
		const [, old, young] = variant.split(':');
		const own: ResourceLimits = {};
		if (old) own.maxOldGenerationSizeMb = Number(old);
		if (young) own.maxYoungGenerationSizeMb = Number(young);
		series.push(await inProbe(`probe, old ${old || '-'} young ${young || '-'}`, own));
	} else throw new Error(`unknown variant ${variant}`);
}
report(series);
cloneCost();
if (args.profile) await profiles();
