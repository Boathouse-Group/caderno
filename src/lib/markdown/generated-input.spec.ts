import { describe, expect, it } from 'vitest';
import { analyzeNote } from './extract';
import { noteLinkTargets, renderNote } from './render';
import { rendererWords } from './words';

/**
 * Generated inputs through the reader and the note analysis, in micromark's development build
 * (the one Vitest resolves), whose assertions check the tokens each extension makes; the
 * production build does not check them. `noteLinkTargets` and `renderNote` parse with every
 * micromark extension the reader uses (GFM, front matter, highlights, inline footnotes and
 * math), and `analyzeNote` with its own. A failure names the seed and the index of the input,
 * so `generate(SEED)[index]` gives the input back.
 */

const SEED = 0x5eed_0091;
const SHORT_INPUTS = 3000;
const SHORT_MAX = 40;
const LONG_INPUTS = 60;
const LONG_MAX = 600;
/** Far above what any of these inputs takes; a slower one is a scan that went wrong. */
const MAX_MS_PER_INPUT = 1000;
/**
 * The whole run: about 2.5 s here and twice that on a CI runner. The bound that matters is the
 * one per input above; this only keeps a slow runner from ending the test early.
 */
const TEST_TIMEOUT_MS = 60_000;

/**
 * The characters our extensions and the ones the reader configures react to, and a few pieces
 * that open their constructs, so that short inputs reach them.
 */
const PIECES = [
	...'^[]()!|#=$%*_~`<>-:&;\\',
	' ',
	'\t',
	'\n',
	'\r\n',
	'\r',
	...'abxyz019',
	...'éñжß',
	'^[',
	'[[',
	'![[',
	']]',
	'==',
	'%%',
	'$$',
	'```',
	'---\n',
	'> ',
	'- ',
	'1. ',
	'| ',
	'|-|\n',
	'| a |\n| - |\n',
	'[!note]',
	'[^1]',
	'[^1]: ',
	'- [ ] ',
	'http://a.b',
	'www.a.b',
	'a@b.c',
	'&amp;',
	'<b>',
	'<!--'
];

const FRONT_MATTER = '---\na: b\n---\n';

/** mulberry32: a small seeded generator, the same sequence on every runner. */
function random(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
	};
}

function generate(seed: number): string[] {
	const next = random(seed);
	const input = (max: number) => {
		const length = 1 + Math.floor(next() * max);
		let text = '';
		while (text.length < length) text += PIECES[Math.floor(next() * PIECES.length)];
		return text;
	};
	const inputs: string[] = [];
	// Every tenth short input opens with front matter, which only counts at the start.
	for (let i = 0; i < SHORT_INPUTS; i++)
		inputs.push((i % 10 === 0 ? FRONT_MATTER : '') + input(SHORT_MAX));
	for (let i = 0; i < LONG_INPUTS; i++) inputs.push(input(LONG_MAX));
	return inputs;
}

const words = rendererWords();
const options = { resolveLink: () => null, imageLabel: 'External image not shown', words };

describe('generated inputs', () => {
	it(
		'go through the parser, the reader and the note analysis',
		() => {
			const inputs = generate(SEED);
			const failures: string[] = [];
			inputs.forEach((markdown, index) => {
				const where = `seed ${SEED.toString(16)}, input ${index}`;
				const started = performance.now();
				try {
					noteLinkTargets(markdown, 'Here.md');
					renderNote(markdown, options);
					analyzeNote(markdown, 'Here.md');
				} catch (error) {
					failures.push(`${where}: ${String(error).split('\n')[0]}`);
					return;
				}
				const ms = performance.now() - started;
				if (ms > MAX_MS_PER_INPUT) failures.push(`${where}: ${Math.round(ms)} ms`);
			});
			expect(failures.slice(0, 10)).toEqual([]);
		},
		TEST_TIMEOUT_MS
	);
});
