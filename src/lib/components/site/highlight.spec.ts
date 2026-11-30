import { describe, expect, it } from 'vitest';
import en from '../../../../messages/en.json' with { type: 'json' };
import ptPt from '../../../../messages/pt-pt.json' with { type: 'json' };
import type { MessagePart } from '#lib/paraglide/runtime.js';
import { glue, segments, tilt, TILTS } from './highlight.ts';

describe('glue', () => {
	it('keeps the punctuation after a mark on the mark line', () => {
		expect(
			glue([
				{ text: 'Tu', mark: 'sun' },
				{ text: ' e o ', mark: null },
				{ text: 'teu assistente', mark: 'sky' },
				{ text: ', no mesmo caderno.', mark: null }
			])
		).toEqual([
			{ text: 'Tu', mark: 'sun', tail: '' },
			{ text: ' e o ', mark: null, tail: '' },
			{ text: 'teu assistente', mark: 'sky', tail: ',' },
			{ text: ' no mesmo caderno.', mark: null, tail: '' }
		]);
	});

	it('drops a plain run that was only punctuation', () => {
		expect(
			glue([
				{ text: 'Experimenta na tua próxima ', mark: null },
				{ text: 'conversa longa', mark: 'sun' },
				{ text: '.', mark: null }
			])
		).toEqual([
			{ text: 'Experimenta na tua próxima ', mark: null, tail: '' },
			{ text: 'conversa longa', mark: 'sun', tail: '.' }
		]);
	});
});

const text = (value: string): MessagePart => ({ type: 'text', value });
const start = (name: string): MessagePart => ({
	type: 'markup-start',
	name,
	options: {},
	attributes: {}
});
const end = (name: string): MessagePart => ({
	type: 'markup-end',
	name,
	options: {},
	attributes: {}
});

describe('highlight segments', () => {
	it('splits a title into plain runs and marked words', () => {
		expect(
			segments([
				start('sun'),
				text('Tu'),
				end('sun'),
				text(' e o '),
				start('sky'),
				text('teu assistente'),
				end('sky'),
				text(', no mesmo caderno.')
			])
		).toEqual([
			{ text: 'Tu', mark: 'sun' },
			{ text: ' e o ', mark: null },
			{ text: 'teu assistente', mark: 'sky' },
			{ text: ', no mesmo caderno.', mark: null }
		]);
	});

	it('keeps a plain string as one plain run', () => {
		expect(segments('Planos')).toEqual([{ text: 'Planos', mark: null }]);
	});

	it('drops unknown markup and keeps its words plain, as text only', () => {
		expect(segments([text('a '), start('img'), text('<b>b</b>'), end('img'), text(' c')])).toEqual([
			{ text: 'a <b>b</b> c', mark: null }
		]);
	});

	it('takes the innermost mark and leaves no empty runs', () => {
		expect(
			segments([start('sun'), start('sky'), text('x'), end('sky'), text(''), end('sun')])
		).toEqual([{ text: 'x', mark: 'sky' }]);
	});
});

describe('highlight tilts', () => {
	it('stay between -2 and 1 degrees', () => {
		const degrees = TILTS.map((name) => {
			const match = /^(-?)rotate-(?:\[(\d+(?:\.\d+)?)deg\]|(\d+))$/.exec(name);
			expect(match, name).not.toBeNull();
			return Number(match![2] ?? match![3]) * (match![1] ? -1 : 1);
		});
		for (const value of degrees) {
			expect(value).toBeGreaterThanOrEqual(-2);
			expect(value).toBeLessThanOrEqual(1);
		}
	});

	it('are the same for the same sentence, and the next mark takes the next tilt', () => {
		const sentence = 'Tu e o teu assistente, no mesmo caderno.';
		expect(tilt(sentence, 0)).toBe(tilt(sentence, 0));
		const first = TILTS.indexOf(tilt(sentence, 0));
		expect(tilt(sentence, 1)).toBe(TILTS[(first + 1) % TILTS.length]);
	});
});

describe('highlight markup in the messages', () => {
	// The homepage's titles mark their words, and a few messages mark a link; both languages
	// mark the same messages alike.
	const marked = (value: string) => [...value.matchAll(/\{#(\w+)\}/g)].map((match) => match[1]);
	const allowed = new Set(['sun', 'sky', 'link']);
	const other = ptPt as Record<string, unknown>;
	for (const [key, value] of Object.entries(en as Record<string, unknown>)) {
		if (typeof value !== 'string' || !value.includes('{#')) continue;
		it(`${key}: only sun, sky and link, closed, the same in both languages`, () => {
			const translated = String(other[key]);
			expect(marked(value).every((name) => allowed.has(name))).toBe(true);
			expect(marked(translated)).toEqual(marked(value));
			for (const source of [value, translated]) {
				for (const name of marked(source)) {
					expect(source).toContain(`{/${name}}`);
				}
			}
		});
	}
});
