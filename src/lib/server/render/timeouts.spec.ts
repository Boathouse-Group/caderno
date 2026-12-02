import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NoteContext } from '#lib/markdown/render-data.ts';
import { db } from '#lib/server/db/index.ts';
import { renderTimeout } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { parseStored } from '#lib/server/notes/reparse.ts';
import { pruneExpired } from '#lib/server/retention.ts';
import {
	plainNoteHtml,
	RenderBudget,
	renderAllInWorker,
	renderInWorker,
	TIMED_OUT_BEFORE,
	workerPool
} from './note-render';
import { RenderBusy, RenderNoTimeLeft, RenderTimeout } from './pool';
import {
	ranOutOfTime,
	ranOutOfTimeAmong,
	ranOutOfTimeRecently,
	rememberTimeout,
	TIMEOUT_MEMORY_SECONDS,
	timeoutKey
} from './timeouts';

/** A note no render finishes in time (`note-render.spec.ts`). */
const hostile = 'a <!-- '.repeat(36_000);

afterEach(() => {
	vi.restoreAllMocks();
});

/** Moves every remembered time-out of the test back by `seconds`. */
async function age(seconds: number): Promise<void> {
	await db.execute(
		sql`update ${renderTimeout} set expires_at = expires_at - make_interval(secs => ${seconds})`
	);
}

describe('the memory of texts that ran out of time', () => {
	it('answers only the person whose text ran out of time, and names neither', async () => {
		const [mine, theirs] = [randomUUID(), randomUUID()];
		const text = `# Slow ${randomUUID()}`;
		expect(await ranOutOfTimeRecently(mine, text)).toBe(false);
		await rememberTimeout(mine, text);
		expect(await ranOutOfTimeRecently(mine, text)).toBe(true);
		expect(await ranOutOfTimeRecently(theirs, text)).toBe(false);
		expect(await ranOutOfTimeRecently(mine, `${text} `)).toBe(false);
		expect(await ranOutOfTimeAmong(mine, ['other', text])).toEqual([false, true]);
		const rows = [...(await db.execute<{ key: string }>(sql`select key from ${renderTimeout}`))];
		expect(JSON.stringify(rows)).not.toContain(mine);
		expect(JSON.stringify(rows)).not.toContain('Slow');
	});

	it('starts afresh with a new release of the renderer', async () => {
		const person = randomUUID();
		const text = `slow ${randomUUID()}`;
		expect(timeoutKey(person, text, 'one')).not.toBe(timeoutKey(person, text, 'two'));
		await db.execute(
			sql`insert into ${renderTimeout} (key, expires_at)
				values (${timeoutKey(person, text, 'an older release')}, now() + interval '1 minute')`
		);
		expect(await ranOutOfTimeRecently(person, text)).toBe(false);
	});

	it('answers that nothing ran out of time when the database fails, and logs it', async () => {
		const person = randomUUID();
		const text = `slow ${randomUUID()}`;
		await rememberTimeout(person, text);
		vi.spyOn(db, 'execute').mockRejectedValueOnce(new Error('connection lost'));
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		expect(await ranOutOfTimeAmong(person, [text, 'other'])).toEqual([false, false]);
		expect(warn).toHaveBeenCalledWith(
			{ err: expect.any(Error) as Error },
			'render time-outs not read'
		);
	});

	it('forgets a text after a few minutes, and the tick deletes the row', async () => {
		const person = randomUUID();
		const text = `slow ${randomUUID()}`;
		await rememberTimeout(person, text);
		await age(TIMEOUT_MEMORY_SECONDS - 60);
		expect(await ranOutOfTimeRecently(person, text)).toBe(true);
		await age(61);
		expect(await ranOutOfTimeRecently(person, text)).toBe(false);
		const pruned = await pruneExpired();
		expect(pruned.renderTimeouts).toBeGreaterThanOrEqual(1);
		const [left] = await db.execute<{ n: number }>(
			sql`select count(*)::int as n from ${renderTimeout} where expires_at <= now()`
		);
		expect(left.n).toBe(0);
	});

	it('counts a job that ran out of its time, never one that did not start', () => {
		expect(ranOutOfTime(new RenderTimeout('the render took too long'))).toBe(true);
		expect(ranOutOfTime(new RenderNoTimeLeft('no render time left'))).toBe(false);
		expect(ranOutOfTime(new Error('other'))).toBe(false);
		// The logs tell the two apart.
		expect(new RenderNoTimeLeft('no render time left').name).toBe('RenderNoTimeLeft');
	});
});

describe('a text that ran out of time', () => {
	it('is remembered for its person and shows as plain text at once, without a worker', async () => {
		vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		const person = randomUUID();
		const budget = new RenderBudget(300, { person });
		const first = await renderInWorker(hostile, { logId: 'slow', locale: 'en', budget });
		expect(first).toBe(plainNoteHtml(hostile, 'en'));
		expect(await ranOutOfTimeRecently(person, hostile)).toBe(true);

		const run = vi.spyOn(workerPool(), 'run');
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		const again = await renderInWorker(hostile, { logId: 'slow', locale: 'en', owner: person });
		expect(again).toBe(plainNoteHtml(hostile, 'en'));
		expect(run).not.toHaveBeenCalled();
		expect(warn).toHaveBeenCalledWith(
			{ note: 'slow', reason: TIMED_OUT_BEFORE },
			'note shown as plain text'
		);
		// Another person's page renders it again.
		vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		await renderInWorker(hostile, {
			logId: 'slow',
			budget: new RenderBudget(300, { person: randomUUID() })
		});
		expect(run).toHaveBeenCalledTimes(1);
	}, 30_000);

	it('of a page whose time another text used up is not remembered', async () => {
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		const person = randomUUID();
		const budget = new RenderBudget(300, { person });
		await renderInWorker(hostile, { logId: 'slow', budget });
		const html = await renderInWorker('**fine**', { logId: 'fine', locale: 'en', budget });
		expect(html).toBe(plainNoteHtml('**fine**', 'en'));
		expect(await ranOutOfTimeRecently(person, '**fine**')).toBe(false);
		expect(warn).toHaveBeenLastCalledWith(
			{ note: 'fine', reason: 'RenderNoTimeLeft' },
			'note shown as plain text'
		);
	}, 30_000);

	it('with embedded notes is not remembered under the note’s own text', async () => {
		vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		const person = randomUUID();
		const own = `![[Slow]] ${randomUUID()}`;
		const context: NoteContext = {
			path: 'Here.md',
			notes: new Map([
				['Here.md', { content: own, links: new Map() }],
				['Slow.md', { content: hostile, links: new Map() }]
			])
		};
		const budget = new RenderBudget(300, { person });
		vi.spyOn(workerPool(), 'run').mockRejectedValueOnce(new RenderTimeout('too long'));
		const html = await renderInWorker(own, { logId: 'here', locale: 'en', budget, context });
		expect(html).toBe(plainNoteHtml(own, 'en'));
		expect(await ranOutOfTimeRecently(person, own)).toBe(false);
	});
});

describe('the texts of one page (a team’s skills)', () => {
	it('render within one time limit for all of them', async () => {
		vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		const person = randomUUID();
		const texts = [
			{ content: '**one**', logId: 'one' },
			{ content: hostile, logId: 'slow' },
			{ content: '**three**', logId: 'three' },
			{ content: hostile.slice(1), logId: 'slow too' }
		];
		const html = await renderAllInWorker(texts, { owner: person, locale: 'en', timeLimitMs: 500 });
		expect(html).toEqual([
			'<p><strong>one</strong></p>',
			plainNoteHtml(hostile, 'en'),
			plainNoteHtml('**three**', 'en'),
			plainNoteHtml(hostile.slice(1), 'en')
		]);
		// The slow text started after another one used some of the time: it is not remembered.
		expect(await ranOutOfTimeAmong(person, [hostile, '**three**', hostile.slice(1)])).toEqual([
			false,
			false,
			false
		]);
	}, 30_000);

	it('remember a text that ran out of the whole time, and skip it on the next load', async () => {
		vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		const person = randomUUID();
		const texts = [
			{ content: hostile, logId: 'slow' },
			{ content: '**two**', logId: 'two' }
		];
		await renderAllInWorker(texts, { owner: person, locale: 'en', timeLimitMs: 500 });
		expect(await ranOutOfTimeAmong(person, [hostile, '**two**'])).toEqual([true, false]);

		const run = vi.spyOn(workerPool(), 'run');
		const next = await renderAllInWorker(texts, {
			owner: person,
			locale: 'en',
			timeLimitMs: 500
		});
		expect(next).toEqual([plainNoteHtml(hostile, 'en'), '<p><strong>two</strong></p>']);
		expect(run).toHaveBeenCalledTimes(1);
	}, 30_000);

	it('wait for a free worker within one deadline for all of them', async () => {
		const run = vi.spyOn(workerPool(), 'run').mockImplementation(async () => {
			await new Promise((resolve) => setTimeout(resolve, 200));
			return { result: '<p>done</p>', ms: 200 };
		});
		const texts = ['**a**', '**b**', '**c**'].map((content) => ({ content, logId: content }));
		await renderAllInWorker(texts, { owner: randomUUID(), locale: 'en', maxWaitMs: 4000 });
		expect(run).toHaveBeenCalledTimes(3);
		const waits = run.mock.calls.map((call) => call[2]?.maxWaitMs ?? Number.NaN);
		expect(waits[0]).toBeLessThanOrEqual(4000);
		expect(waits[0]).toBeGreaterThan(3500);
		// Each job gets what is left of the one deadline, not a wait of its own.
		expect(waits[0] - waits[1]).toBeGreaterThanOrEqual(150);
		expect(waits[1] - waits[2]).toBeGreaterThanOrEqual(150);
	});

	it('show the rest as plain text when no worker was free in time', async () => {
		vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		const run = vi
			.spyOn(workerPool(), 'run')
			.mockRejectedValueOnce(new RenderBusy('no render worker was free in time'));
		const texts = ['**a**', '**b**', '**c**'].map((content) => ({ content, logId: content }));
		const html = await renderAllInWorker(texts, { owner: randomUUID(), locale: 'en' });
		expect(html).toEqual(texts.map(({ content }) => plainNoteHtml(content, 'en')));
		expect(run).toHaveBeenCalledTimes(1);
	});
});

describe('the jobs of a note', () => {
	it('name the note to the pool, beside the person', async () => {
		const run = vi.spyOn(workerPool(), 'run');
		const budget = new RenderBudget(undefined, { person: 'reader', note: 'note-1' });
		await budget.run({ kind: 'analyze', path: 'a.md', content: 'a' });
		expect(run.mock.calls[0][2]).toEqual({ owner: 'reader', note: 'note-1' });
		await renderInWorker('a', { logId: 'x', owner: 'reader', note: 'note-2' });
		expect(run.mock.calls[1][2]).toEqual({ owner: 'reader', note: 'note-2' });
		// The parse of a stored note: a page's, a write's, the background job's.
		const row = { id: 'note-3', version: 1, path: 'a.md', content: 'a', metaPending: false };
		await parseStored(row, { logId: 'x', owner: ['\0background', 'writer'] });
		expect(run.mock.calls[2][2]).toMatchObject({
			owner: ['\0background', 'writer'],
			note: 'note-3'
		});
	});
});
