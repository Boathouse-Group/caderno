/**
 * The inputs that check the inline constructs of `linear-inline.ts`, shared by the tests
 * (a small part of them) and `scripts/inline-linearity.ts` (all of them).
 */
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { remarkHighlightMark } from 'remark-highlight-mark';
import { remarkObsidianSyntax } from './obsidian.ts';
import { remarkLinearInline } from './linear-inline.ts';

export const SEED = 0x11ea_0073;

const PIECES = [
	...'*_~=*_~=[]()!^`\\$<>|#. ,a\n',
	'b',
	'é',
	'**',
	'__',
	'~~',
	'==',
	'***',
	'___',
	'[a](b)',
	'[[',
	']]',
	'![',
	'^[',
	'[^1]',
	'\\*',
	'<b>',
	'a@b.c',
	'_a@b.c',
	'www.a.b',
	'http://a.b/c',
	'https://a',
	'h',
	'w',
	'](b)',
	'[a]',
	'> ',
	'- ',
	'| a |\n| - |\n'
];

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

export function generate(seed: number, count: number, max: number): string[] {
	const next = random(seed);
	const inputs: string[] = [];
	for (let i = 0; i < count; i++) {
		const length = 1 + Math.floor(next() * max);
		let text = '';
		for (let j = 0; j < length; j++) text += PIECES[Math.floor(next() * PIECES.length)];
		inputs.push(text);
	}
	return inputs;
}

/** Short generated inputs, then long ones. */
export function generatedInputs(short: number, long: number): string[] {
	return [...generate(SEED, short, 24), ...generate(SEED + 1, long, 300)];
}

/** The reader's extensions, or the note analysis's (no highlights, no Obsidian syntax). */
export function parser(reader: boolean, linear: boolean): { parse(markdown: string): unknown } {
	const processor = unified().use(remarkParse).use(remarkGfm);
	if (reader) processor.use(remarkHighlightMark).use(remarkObsidianSyntax);
	if (linear) processor.use(remarkLinearInline);
	return processor;
}

/** The inputs that parse to another tree with the extension than without it. */
export function differences(inputs: string[], reader: boolean): string[] {
	const theirs = parser(reader, false);
	const ours = parser(reader, true);
	const found: string[] = [];
	for (const [index, markdown] of inputs.entries()) {
		if (JSON.stringify(ours.parse(markdown)) !== JSON.stringify(theirs.parse(markdown))) {
			found.push(`input ${index}: ${JSON.stringify(markdown)}`);
		}
	}
	return found;
}

export interface Row {
	before: string;
	unit: string;
}

const UNITS = [
	'*x* ',
	'_x_ ',
	'**x** ',
	'__x__ ',
	'***x*** ',
	'*a **b ',
	'*x ',
	'x* ',
	'_x ',
	'x_ ',
	'~x~ ',
	'~~x~~ ',
	'~~x ',
	'x~~ ',
	'==x== ',
	'==x ',
	'x== ',
	'`x` ',
	'[a](b) ',
	'[a] ',
	'a] ',
	'[[a]] ',
	'![[a]] ',
	'#a ',
	'$x$ ',
	'[^1] ',
	'^[x] ',
	'^[',
	'<u>x</u> ',
	'%%x%% ',
	'x@y.z ',
	'www.a.b ',
	'http://a.b '
];

/** Units that follow an opening marker. */
const OPENINGS: [string, string][] = [
	['> ', '*x* '],
	['- ', '**x** '],
	['# ', '_x_ '],
	['[', '*x* '],
	['[', '~~x~~ '],
	['![', '==x== '],
	['[', 'x@y.z '],
	['**', '`x` '],
	['_', '[a](b) '],
	['==', '#a '],
	['~~', 'www.a.b '],
	['<u>', '[[a]] ']
];

/** Every construct the linearity check reads. */
export const ROWS: Row[] = [
	...UNITS.map((unit) => ({ before: '', unit })),
	...OPENINGS.map(([before, unit]) => ({ before, unit }))
];

/** The few of them the tests read. */
export const SAMPLE_ROWS: Row[] = [
	{ before: '', unit: '*a **b ' },
	{ before: '', unit: '~~x ' },
	{ before: '', unit: '`x` ' },
	{ before: '', unit: 'x@y.z ' },
	{ before: '[', unit: '*x* ' }
];

/** The text of a row at about `kb` KB. */
export function rowText({ before, unit }: Row, kb: number): string {
	return before + unit.repeat(Math.floor((kb * 1024) / unit.length));
}
