import { describe, expect, it } from 'vitest';
import { inNotesTurn, inTurn } from './turns';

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
});
