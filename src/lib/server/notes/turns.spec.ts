import { describe, expect, it, vi } from 'vitest';
import { logger } from '#lib/server/logger.ts';
import { parseLimits } from '#lib/server/render/note-parse.ts';
import { NoteError } from './scope';
import { inNotesTurn, inTurn, TURN_BUSY_MESSAGE, TURN_WAIT_MS } from './turns';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('turns per note', () => {
	it('run the turns of a key one after another, and other keys meanwhile', async () => {
		const order: string[] = [];
		const step = (name: string, ms: number) => async () => {
			order.push(`${name} start`);
			await sleep(ms);
			order.push(`${name} end`);
		};
		await Promise.all([
			inTurn(['a'], step('1', 30)),
			inTurn(['a', 'b'], step('2', 10)),
			inTurn(['b'], step('3', 10)),
			inTurn(['c'], step('4', 0))
		]);
		expect(order).toEqual([
			'1 start',
			'4 start',
			'4 end',
			'1 end',
			'2 start',
			'2 end',
			'3 start',
			'3 end'
		]);
	});

	it('end a turn whose work throws, and serve the next one', async () => {
		await expect(inTurn(['a'], () => Promise.reject(new Error('no')))).rejects.toThrow('no');
		expect(await inTurn(['a'], () => Promise.resolve('next'))).toBe('next');
	});

	it('take the turn again with fresh keys when the transaction finds another note', async () => {
		const reads = [['note:1'], ['note:2'], ['note:3']];
		let read = 0;
		const held: string[] = [];
		const result = await inNotesTurn(
			() => Promise.resolve(reads[read++]),
			(turn) => {
				// The note at the path is note 2 by now.
				turn.hold('note:2');
				held.push(`try ${read}`);
				return Promise.resolve('done');
			}
		);
		expect(result).toBe('done');
		expect(held).toEqual(['try 2']);
		// The last try checks nothing.
		read = 0;
		let tries = 0;
		await inNotesTurn(
			() => Promise.resolve(reads[0]),
			(turn) => {
				tries++;
				turn.hold('note:9');
				return Promise.resolve();
			}
		);
		expect(tries).toBe(3);
	});

	it('fail a change that waits too long with busy, and keep its place for the turns after it', async () => {
		const order: string[] = [];
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		const holder = inTurn(['a'], async () => {
			order.push('holder start');
			await held;
			order.push('holder end');
		});
		// Waits a moment for the holder, then gives up without running.
		const late = inTurn(['a'], () => Promise.resolve(order.push('late ran')), 20);
		await expect(late).rejects.toSatisfy(
			(err) => err instanceof NoteError && err.code === 'busy' && err.message === TURN_BUSY_MESSAGE
		);
		// A turn taken after the one that gave up still waits for the holder.
		const next = inTurn(['a'], () => Promise.resolve(order.push('next ran')));
		await sleep(30);
		expect(order).toEqual(['holder start']);
		release();
		await Promise.all([holder, next]);
		expect(order).toEqual(['holder start', 'holder end', 'next ran']);
	});

	it('log the wait of a change that gave up, without a note path', async () => {
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		const holder = inTurn(['note:secret-id'], () => held);
		await expect(inTurn(['note:secret-id', 'b'], () => Promise.resolve(), 10)).rejects.toThrow();
		release();
		await holder;
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn).toHaveBeenCalledWith(
			{ keys: 2, waitMs: 10 },
			'a note change gave up waiting for its turn'
		);
		vi.restoreAllMocks();
	});

	it('wait longer than the first parse of a section edit: the write wait plus the parse limit', () => {
		// The first parse of a section edit waits for a worker, then parses; the retries get the
		// rest of the wait (`editNote` in `service.spec.ts`).
		expect(TURN_WAIT_MS).toBeGreaterThan(parseLimits.maxWaitMs.write + parseLimits.timeLimitMs);
	});
});
