import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderNote } from '#lib/markdown/render.ts';
import { contextOptions, type NoteContext } from '#lib/markdown/render-data.ts';
import { rendererWords } from '#lib/markdown/words.ts';
import { logger } from '#lib/server/logger.ts';
import {
	noteLogId,
	plainNoteHtml,
	RENDER_TIME_LIMIT_MS,
	RenderBudget,
	renderInWorker
} from './note-render';
import type { RenderJob } from './jobs';
import {
	RenderBusy,
	RenderClosed,
	RenderFailed,
	RenderPool,
	RenderSuperseded,
	RenderTimeout,
	type Priority,
	type RunOptions
} from './pool';

/** The test worker whose jobs wait for the test to open their gates (`gate-worker.ts`). */
const GATE_WORKER = new URL('../../../../tests/helpers/gate-worker.ts', import.meta.url);

/**
 * `count` jobs for the gate worker. `started` gives the jobs that started, in order; `open`
 * lets a job end, or run straight through when it has not started yet.
 */
function gates(count: number) {
	const state = new Int32Array(new SharedArrayBuffer(4 * count));
	const order = new Int32Array(new SharedArrayBuffer(4 * (count + 1)));
	return {
		job: (index: number) => ({ kind: 'gate', index, state, order }) as unknown as RenderJob,
		started: () => Array.from(order.subarray(1, 1 + Atomics.load(order, 0))),
		open(...indexes: number[]) {
			for (const i of indexes) {
				Atomics.store(state, i, 2);
				Atomics.notify(state, i);
			}
		}
	};
}

/** A pool of `size` gate workers, with waits and time limits no test reaches. */
function gatePool(size: number) {
	const pool = new RenderPool({ size, resourceLimits: {}, maxWaitMs: 120_000, file: GATE_WORKER });
	const g = gates(64);
	const run = (index: number, options: RunOptions = {}) => pool.run(g.job(index), 120_000, options);
	/** Waits until `count` jobs have started, and gives them in order. */
	const startedUpTo = async (count: number) => {
		await vi.waitFor(() => expect(g.started().length).toBeGreaterThanOrEqual(count), {
			timeout: 20_000,
			interval: 5
		});
		return g.started();
	};
	return { pool, g, run, startedUpTo };
}

/**
 * A note no render finishes in time: 250 KB of HTML comments that never close, which micromark
 * reads to the end of the paragraph from each of them.
 */
const hostile = 'a <!-- '.repeat(36_000);

const context: NoteContext = {
	path: 'Work/Plan.md',
	notes: new Map([
		[
			'Work/Plan.md',
			{
				content: '',
				links: new Map([
					['Menu', { path: 'Work/Menu.md', href: '/notes/Work/Menu.md' }],
					['Secret', null]
				])
			}
		],
		[
			'Work/Menu.md',
			{
				content: '## Dishes\n\nCod ^[with *oil*] and [[Secret]]',
				links: new Map([['Secret', null]])
			}
		]
	])
};

afterEach(() => {
	vi.restoreAllMocks();
});

describe('notes render in a worker', () => {
	it('give the same HTML as the renderer itself', async () => {
		const note = [
			'# Plan',
			'> [!tip]- Fold',
			'> body $x^2$ and ==mark==',
			'',
			'See [[Menu#Dishes]], [[Secret]] and #tag^[inline]',
			'',
			'![[Menu]]',
			'',
			'<details><summary>More</summary>',
			'',
			'```js\nconst a = 1;\n```',
			'',
			'</details>'
		].join('\n');
		const page = { title: 'Plan', missingLabel: 'No note' };
		const html = await renderInWorker(note, { ...page, context, locale: 'pt-pt', logId: 'test' });
		expect(html).toBe(
			renderNote(note, { ...contextOptions(context), ...page, words: rendererWords('pt-pt') })
		);
		expect(html).toContain('class="note-embed"');
		expect(html).toContain('Notas de rodapé');
	});

	it('show a note that runs out of time as plain text, without holding up the server', async () => {
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		// Start a worker first, so the time measured is the render's.
		await renderInWorker('warm', { logId: 'warm' });
		let ticks = 0;
		const timer = setInterval(() => ticks++, 50);
		const start = performance.now();
		const html = await renderInWorker(hostile, {
			locale: 'en',
			logId: noteLogId('Shared/Hostile.md')
		});
		const elapsed = performance.now() - start;
		clearInterval(timer);
		expect(html).toBe(plainNoteHtml(hostile, 'en'));
		expect(html).toContain('This note could not be formatted, so it shows as plain text.');
		expect(elapsed).toBeGreaterThanOrEqual(RENDER_TIME_LIMIT_MS - 50);
		expect(elapsed).toBeLessThan(RENDER_TIME_LIMIT_MS + 3000);
		// The event loop kept running while the worker rendered.
		expect(ticks).toBeGreaterThan(RENDER_TIME_LIMIT_MS / 50 / 2);
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn).toHaveBeenCalledWith(
			{ note: noteLogId('Shared/Hostile.md'), reason: 'RenderTimeout' },
			'note shown as plain text'
		);
		expect(JSON.stringify(warn.mock.calls)).not.toContain('Hostile');
		// The worker that ran out of time was replaced: the next note renders.
		expect(await renderInWorker('**next**', { logId: 'next' })).toBe(
			'<p><strong>next</strong></p>'
		);
	}, 40_000);

	it('show a note whose render throws as plain text, in the reader language', async () => {
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		// Quotes nested 20 000 deep overflow the call stack of the renderer's tree walks.
		const deep = `${'>'.repeat(20_000)} <b>&`;
		const html = await renderInWorker(deep, { locale: 'pt-pt', logId: 'deep' });
		expect(html).toBe(plainNoteHtml(deep, 'pt-pt'));
		expect(html).toContain(
			'<p class="note-render-fallback" role="note">Não foi possível formatar esta nota, por isso aparece como texto simples.</p>'
		);
		expect(html).toContain('&#60;b&#62;&#38;</div>');
		expect(warn).toHaveBeenCalledWith(
			{ note: 'deep', reason: 'RenderFailed' },
			'note shown as plain text'
		);
	});

	it('share one time limit between the steps of a page', async () => {
		const budget = new RenderBudget(RENDER_TIME_LIMIT_MS);
		await expect(
			budget.run({ kind: 'targets', notes: [{ path: 'x.md', content: hostile }] })
		).rejects.toBeInstanceOf(RenderTimeout);
		await expect(
			budget.run({ kind: 'targets', notes: [{ path: 'x.md', content: 'a' }] })
		).rejects.toBeInstanceOf(RenderTimeout);
	}, 40_000);
});

describe('the render pool', () => {
	it('keeps rendering on its other worker while one runs out of time', async () => {
		const pool = new RenderPool({
			size: 2,
			resourceLimits: { maxOldGenerationSizeMb: 256 },
			maxWaitMs: 10_000
		});
		try {
			const job = {
				kind: 'render' as const,
				content: hostile,
				context: { notes: new Map() },
				words: { words: rendererWords('en') }
			};
			let slowDone = false;
			const slow = pool.run(job, 3000).finally(() => (slowDone = true));
			const quick = await pool.run(
				{ kind: 'targets', notes: [{ path: 'c.md', content: '[[Other]] ![[Box]]' }] },
				3000
			);
			// The other worker answered while the first one was still busy.
			expect(slowDone).toBe(false);
			expect(quick.result).toEqual([{ links: ['Other', 'Box'], embeds: ['Box'] }]);
			await expect(slow).rejects.toBeInstanceOf(RenderTimeout);
		} finally {
			await pool.close();
		}
	});

	it('serves writes first, then reads, then search excerpts, then the background job', async () => {
		const pool = new RenderPool({ size: 2, resourceLimits: {}, maxWaitMs: 30_000 });
		try {
			const job = { kind: 'plain' as const, contents: ['a'] };
			// The other worker, busy with a person's job until it runs out of time.
			const other = pool.run(
				{
					kind: 'render',
					content: hostile,
					context: { notes: new Map() },
					words: { words: rendererWords('en') }
				},
				2000,
				{ owner: 'someone' }
			);
			await pool.run(job, 5000, { owner: 'warm' });
			// The worker left, busy until the hostile render runs out of time.
			const busy = pool.run(
				{
					kind: 'render',
					content: hostile,
					context: { notes: new Map() },
					words: { words: rendererWords('en') }
				},
				1000,
				{ priority: 'write' }
			);
			const done: string[] = [];
			const queue = (name: string, priority?: Priority) =>
				pool.run(job, 5000, { priority }).then(() => done.push(name));
			// A search's excerpts and the background job queued first, as a burst.
			const all = [
				queue('background', 'background'),
				queue('excerpt 1', 'excerpt'),
				queue('excerpt 2', 'excerpt'),
				queue('read'),
				queue('write', 'write')
			];
			await expect(busy).rejects.toBeInstanceOf(RenderTimeout);
			await expect(other).rejects.toBeInstanceOf(RenderTimeout);
			await Promise.all(all);
			expect(done).toEqual(['write', 'read', 'excerpt 1', 'excerpt 2', 'background']);
		} finally {
			await pool.close();
		}
	});

	it('starts a background job only while another worker is idle', async () => {
		const pool = new RenderPool({ size: 2, resourceLimits: {}, maxWaitMs: 30_000 });
		try {
			const quick = { kind: 'plain' as const, contents: ['a'] };
			// Both workers idle once they have started: a background job runs.
			await pool.run(quick, 5000, { priority: 'background', maxWaitMs: 10_000 });
			// One worker busy with a person's slow job: the idle one is the last free worker.
			const slow = pool.run(
				{
					kind: 'render',
					content: hostile,
					context: { notes: new Map() },
					words: { words: rendererWords('en') }
				},
				2500,
				{ owner: 'A' }
			);
			const background = pool.run(quick, 5000, { priority: 'background', maxWaitMs: 1000 });
			await expect(background).rejects.toBeInstanceOf(RenderBusy);
			// A person's job takes the idle worker at once, and so does the background job's next
			// try once the slow job has ended.
			const started = performance.now();
			await pool.run(quick, 5000, { owner: 'B', priority: 'excerpt' });
			expect(performance.now() - started).toBeLessThan(1000);
			await expect(slow).rejects.toBeInstanceOf(RenderTimeout);
			await pool.run(quick, 5000, { priority: 'background', maxWaitMs: 5000 });
		} finally {
			await pool.close();
		}
	});

	it('runs at most one job of a person at a time, and other people’s jobs meanwhile', async () => {
		const pool = new RenderPool({ size: 2, resourceLimits: {}, maxWaitMs: 30_000 });
		try {
			const slowJob = {
				kind: 'render' as const,
				content: hostile,
				context: { notes: new Map() },
				words: { words: rendererWords('en') }
			};
			const quick = { kind: 'plain' as const, contents: ['a'] };
			const done: string[] = [];
			// A's slow job holds one worker; A's next job waits although the other worker is free.
			const slow = pool.run(slowJob, 1500, { owner: 'A', priority: 'write' });
			const aNext = pool
				.run(quick, 5000, { owner: 'A', priority: 'write' })
				.then(() => done.push('A'));
			const bJob = pool.run(quick, 5000, { owner: 'B' }).then(() => done.push('B'));
			await bJob;
			expect(done).toEqual(['B']);
			await expect(slow).rejects.toBeInstanceOf(RenderTimeout);
			await aNext;
			expect(done).toEqual(['B', 'A']);
		} finally {
			await pool.close();
		}
	});

	it("never makes another person's page wait behind one person's flood of slow jobs", async () => {
		const { pool, g, run, startedUpTo } = gatePool(2);
		try {
			const A = 'person A';
			// A floods the pool: a slow note open in 6 tabs, 4 writes of it, and the background
			// parse of A's note, which counts for the job's shared key and for A.
			const flood = [
				...[0, 1, 2, 3, 4, 5].map((i) => run(i, { owner: A })),
				...[6, 7, 8, 9].map((i) => run(i, { owner: A, priority: 'write' })),
				run(10, { owner: ['\0background', A], priority: 'background' })
			];
			// A's first write holds one worker, and nothing else of A's starts beside it.
			expect(await startedUpTo(1)).toEqual([6]);
			// Another person's page takes the other worker at once.
			const c = run(20, { owner: 'person C' });
			expect(await startedUpTo(2)).toEqual([6, 20]);
			// Both workers busy: B's page starts on the next worker that is free, ahead of A's
			// next jobs, although they came first and some are writes.
			const b = run(21, { owner: 'person B' });
			g.open(6);
			expect(await startedUpTo(3)).toEqual([6, 20, 21]);
			// C's page ends: A's next job takes that worker, and the background parse of A's note
			// does not start beside it.
			g.open(20);
			expect(await startedUpTo(4)).toEqual([6, 20, 21, 7]);
			// B's page ends, and B opens another: it starts at once, beside A's job.
			g.open(21);
			const b2 = run(22, { owner: 'person B' });
			expect(await startedUpTo(5)).toEqual([6, 20, 21, 7, 22]);
			g.open(...Array.from({ length: 64 }, (_, i) => i));
			await Promise.all([...flood, c, b, b2]);
			// A's jobs ran one at a time, writes first, and the background parse last.
			expect(g.started()).toEqual([6, 20, 21, 7, 22, 8, 9, 0, 1, 2, 3, 4, 5, 10]);
		} finally {
			g.open(...Array.from({ length: 64 }, (_, i) => i));
			await pool.close();
		}
	}, 60_000);

	it("starts no job of the writer while the background parse of the writer's note runs", async () => {
		const { pool, g, run, startedUpTo } = gatePool(2);
		try {
			// The background job's parse counts for its shared key and for the note's last writer.
			const bg = run(0, { owner: ['\0background', 'A'], priority: 'background' });
			expect(await startedUpTo(1)).toEqual([0]);
			const a = run(1, { owner: 'A', priority: 'write' });
			const b = run(2, { owner: 'B' });
			// Another person's job starts on the free worker; the writer's job keeps waiting.
			expect(await startedUpTo(2)).toEqual([0, 2]);
			await new Promise((resolve) => setTimeout(resolve, 300));
			expect(g.started()).toEqual([0, 2]);
			// The writer's job starts once the parse of their note ends.
			g.open(0, 2);
			expect(await startedUpTo(3)).toEqual([0, 2, 1]);
			g.open(1);
			await Promise.all([bg, a, b]);
		} finally {
			g.open(...Array.from({ length: 64 }, (_, i) => i));
			await pool.close();
		}
	}, 30_000);

	it('gives the other worker to another note while a note has a job running', async () => {
		const { pool, g, run, startedUpTo } = gatePool(2);
		try {
			// A opens a slow note and X another one: both workers are busy.
			const a = run(0, { owner: 'A', note: 'slow' });
			expect(await startedUpTo(1)).toEqual([0]);
			const x = run(1, { owner: 'X', note: 'x' });
			expect(await startedUpTo(2)).toEqual([0, 1]);
			// C opens another note, then B opens the slow note too.
			const c = run(2, { owner: 'C', note: 'other' });
			const b = run(3, { owner: 'B', note: 'slow' });
			// X's job ends: C gets that worker, and B's job gives way to it.
			g.open(1);
			expect(await startedUpTo(3)).toEqual([0, 1, 2]);
			// C's job ends: with nothing else waiting, B's job takes the worker beside A's.
			g.open(2);
			expect(await startedUpTo(4)).toEqual([0, 1, 2, 3]);
			g.open(0, 3);
			await Promise.all([a, x, b, c]);
		} finally {
			g.open(...Array.from({ length: 64 }, (_, i) => i));
			await pool.close();
		}
	}, 30_000);

	it("never makes a note's owner wait behind another reader's jobs of that note", async () => {
		const two = gatePool(2);
		try {
			// A reads O's shared note and queues more jobs of it; O opens the note too.
			const a = [0, 1, 2].map((i) => two.run(i, { owner: 'A', note: 'shared' }));
			expect(await two.startedUpTo(1)).toEqual([0]);
			const o = two.run(3, { owner: 'O', note: 'shared' });
			// Nothing else may start: O's job takes the free worker at once.
			expect(await two.startedUpTo(2)).toEqual([0, 3]);
			two.g.open(0, 1, 2, 3);
			await Promise.all([...a, o]);
		} finally {
			two.g.open(...Array.from({ length: 64 }, (_, i) => i));
			await two.pool.close();
		}
		const one = gatePool(1);
		try {
			const a = [0, 1, 2].map((i) => one.run(i, { owner: 'A', note: 'shared' }));
			expect(await one.startedUpTo(1)).toEqual([0]);
			const o = one.run(3, { owner: 'O', note: 'shared' });
			one.g.open(0, 1, 2, 3);
			await Promise.all([...a, o]);
			// The note takes no turns: O's job is in the first round, ahead of A's next ones.
			expect(one.g.started()).toEqual([0, 3, 1, 2]);
		} finally {
			one.g.open(...Array.from({ length: 64 }, (_, i) => i));
			await one.pool.close();
		}
	}, 60_000);

	it("starts a note's owner's job before the jobs of other notes queued after it", async () => {
		const { pool, g, run, startedUpTo } = gatePool(2);
		try {
			// A's job of the shared note and X's job hold both workers.
			const a = run(0, { owner: 'A', note: 'shared' });
			const x = run(1, { owner: 'X', note: 'x' });
			expect(await startedUpTo(2)).toEqual([0, 1]);
			// O opens the shared note, then other people's short jobs queue behind it, one of them
			// a second job of C, which is in a later round.
			const o = run(2, { owner: 'O', note: 'shared' });
			const later = [
				run(3, { owner: 'D', note: 'd' }),
				run(4, { owner: 'C', note: 'c1' }),
				run(5, { owner: 'C', note: 'c2' }),
				run(6, { owner: 'E', note: 'e' })
			];
			// A worker is free: O's job starts first, as it would without notes.
			g.open(1);
			expect(await startedUpTo(3)).toEqual([0, 1, 2]);
			g.open(2);
			expect(await startedUpTo(4)).toEqual([0, 1, 2, 3]);
			g.open(3);
			expect(await startedUpTo(5)).toEqual([0, 1, 2, 3, 4]);
			g.open(4);
			expect(await startedUpTo(6)).toEqual([0, 1, 2, 3, 4, 6]);
			g.open(0, 5, 6);
			await Promise.all([a, x, o, ...later]);
		} finally {
			g.open(...Array.from({ length: 64 }, (_, i) => i));
			await pool.close();
		}
	}, 30_000);

	it("starts a write's parse beside another person's job of the same note", async () => {
		const { pool, g, run, startedUpTo } = gatePool(2);
		try {
			const read = run(0, { owner: 'R', note: 'n' });
			expect(await startedUpTo(1)).toEqual([0]);
			const write = run(1, {
				owner: 'W',
				note: 'n',
				priority: 'write',
				latest: { key: 'n', version: 2 }
			});
			expect(await startedUpTo(2)).toEqual([0, 1]);
			g.open(0, 1);
			await Promise.all([read, write]);
		} finally {
			g.open(...Array.from({ length: 64 }, (_, i) => i));
			await pool.close();
		}
	}, 30_000);

	it('takes turns between people: one job of each waiting person per round', async () => {
		const { pool, g, run, startedUpTo } = gatePool(1);
		try {
			const first = run(0, { owner: 'Z' });
			expect(await startedUpTo(1)).toEqual([0]);
			const jobs = [
				run(1, { owner: 'A' }),
				run(2, { owner: 'A' }),
				run(3, { owner: 'A' }),
				run(4, { owner: 'B' }),
				run(5, { owner: 'B', priority: 'write' }),
				run(6, { owner: 'C' })
			];
			g.open(...Array.from({ length: 7 }, (_, i) => i));
			await Promise.all([first, ...jobs]);
			// Round one: B's write first, then A and C in the order they came. Round two: A, B.
			// Round three: A.
			expect(g.started()).toEqual([0, 5, 1, 6, 2, 4, 3]);
		} finally {
			g.open(...Array.from({ length: 64 }, (_, i) => i));
			await pool.close();
		}
	}, 60_000);

	it('keeps one waiting job per latest key: a newer one takes its place in the line', async () => {
		const { pool, g, run, startedUpTo } = gatePool(1);
		try {
			const busy = run(0, { owner: 'Z' });
			await startedUpTo(1);
			const write = (index: number, owner: string, version?: number) =>
				run(index, {
					owner,
					priority: 'write',
					latest: version === undefined ? undefined : { key: 'note:1', version }
				});
			const first = write(1, 'A', 1);
			const other = write(2, 'B');
			const second = write(3, 'A', 2);
			const third = write(4, 'A', 3);
			await expect(first).rejects.toBeInstanceOf(RenderSuperseded);
			await expect(second).rejects.toBeInstanceOf(RenderSuperseded);
			g.open(0, 2, 4);
			await Promise.all([busy, other, third]);
			expect(g.started()).toEqual([0, 4, 2]);
		} finally {
			g.open(...Array.from({ length: 64 }, (_, i) => i));
			await pool.close();
		}
	}, 60_000);

	it('keeps the waiting job of a higher version when an older one comes later', async () => {
		const { pool, g, run, startedUpTo } = gatePool(1);
		try {
			const busy = run(0, { owner: 'Z' });
			await startedUpTo(1);
			const write = (index: number, version: number) =>
				run(index, { owner: 'A', priority: 'write', latest: { key: 'note:1', version } });
			const newer = write(1, 5);
			// An older version, or the same one, gives way at once and takes no place in the line.
			await expect(write(2, 4)).rejects.toBeInstanceOf(RenderSuperseded);
			await expect(write(3, 5)).rejects.toBeInstanceOf(RenderSuperseded);
			g.open(0, 1);
			await Promise.all([busy, newer]);
			expect(g.started()).toEqual([0, 1]);
		} finally {
			g.open(...Array.from({ length: 64 }, (_, i) => i));
			await pool.close();
		}
	}, 60_000);

	it('fails its running and waiting jobs with RenderClosed when it closes', async () => {
		const { pool, g, run, startedUpTo } = gatePool(1);
		const failure = (p: Promise<unknown>) =>
			p.then(
				() => null,
				(err: unknown) => err
			);
		const running = failure(run(0, { owner: 'A' }));
		await startedUpTo(1);
		const waiting = failure(run(1, { owner: 'B' }));
		const closing = pool.close();
		g.open(0, 1);
		await closing;
		expect(await running).toBeInstanceOf(RenderClosed);
		expect(await waiting).toBeInstanceOf(RenderClosed);
		await expect(run(2)).rejects.toBeInstanceOf(RenderClosed);
	}, 30_000);

	it('fails a job whose worker cannot start, and the jobs waiting with it', async () => {
		const pool = new RenderPool({
			size: 1,
			resourceLimits: {},
			maxWaitMs: 10_000,
			file: new URL('./no-such-worker.ts', import.meta.url)
		});
		try {
			await expect(pool.run({ kind: 'targets', notes: [] }, 1000)).rejects.toBeInstanceOf(
				RenderFailed
			);
		} finally {
			await pool.close();
		}
	});
});
