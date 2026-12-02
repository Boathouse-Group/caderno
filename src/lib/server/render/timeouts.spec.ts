import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { renderTimeout } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { parseStored } from '#lib/server/notes/reparse.ts';
import { pruneExpired } from '#lib/server/retention.ts';
import type { RenderJob } from './jobs';
import { RenderBudget, workerPool } from './note-render';
import { RenderNoTimeLeft, RenderTimeout } from './pool';
import {
	ranOutOfTime,
	ranOutOfTimeAmong,
	ranOutOfTimeRecently,
	rememberTimeout,
	TIMEOUT_MEMORY_SECONDS,
	timeoutKey
} from './timeouts';

/** A note no job reads in time (`note-render.spec.ts`). */
const hostile = 'a <!-- '.repeat(36_000);

/** The targets job of a page that shows `content` alone. */
function targetsOf(content: string): RenderJob {
	return { kind: 'targets', notes: [{ path: 'Here.md', content }] };
}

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
	it('is remembered for its person when the job read that text alone', async () => {
		const person = randomUUID();
		const budget = new RenderBudget(300, { person });
		await expect(budget.run(targetsOf(hostile), hostile)).rejects.toBeInstanceOf(RenderTimeout);
		expect(await ranOutOfTimeRecently(person, hostile)).toBe(true);
		expect(await ranOutOfTimeRecently(randomUUID(), hostile)).toBe(false);
	}, 30_000);

	it('of a page whose time another text used up is not remembered', async () => {
		const person = randomUUID();
		const budget = new RenderBudget(300, { person });
		await expect(budget.run(targetsOf(hostile), hostile)).rejects.toBeInstanceOf(RenderTimeout);
		await expect(budget.run(targetsOf('**fine**'), '**fine**')).rejects.toBeInstanceOf(
			RenderNoTimeLeft
		);
		expect(await ranOutOfTimeRecently(person, '**fine**')).toBe(false);
	}, 30_000);

	it('in a job that reads other notes is not remembered under the note’s own text', async () => {
		const person = randomUUID();
		const own = `![[Slow]] ${randomUUID()}`;
		const budget = new RenderBudget(300, { person });
		vi.spyOn(workerPool(), 'run').mockRejectedValueOnce(new RenderTimeout('too long'));
		const job: RenderJob = {
			kind: 'targets',
			notes: [
				{ path: 'Here.md', content: own },
				{ path: 'Slow.md', content: hostile }
			]
		};
		await expect(budget.run(job)).rejects.toBeInstanceOf(RenderTimeout);
		expect(await ranOutOfTimeRecently(person, own)).toBe(false);
	});
});

describe('the jobs of a note', () => {
	it('name the note to the pool, beside the person', async () => {
		const run = vi.spyOn(workerPool(), 'run');
		const budget = new RenderBudget(undefined, { person: 'reader', note: 'note-1' });
		await budget.run({ kind: 'analyze', path: 'a.md', content: 'a' });
		expect(run.mock.calls[0][2]).toEqual({ owner: 'reader', note: 'note-1' });
		// The parse of a stored note: a page's, a write's, the background job's.
		const row = { id: 'note-3', version: 1, path: 'a.md', content: 'a', metaPending: false };
		await parseStored(row, { logId: 'x', owner: ['\0background', 'writer'] });
		expect(run.mock.calls[1][2]).toMatchObject({
			owner: ['\0background', 'writer'],
			note: 'note-3'
		});
	});
});
