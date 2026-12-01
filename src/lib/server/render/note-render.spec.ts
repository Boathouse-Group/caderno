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
import { RenderBusy, RenderFailed, RenderPool, RenderTimeout, type Priority } from './pool';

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
