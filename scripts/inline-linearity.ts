/**
 * Checks the inline constructs of `src/lib/markdown/linear-inline.ts` in full (decision 0145):
 *
 * - Time: each construct is read at a small and a large size (`noteLinkTargets` and
 *   `analyzeNote`, the parses that show a scan growing faster than the text), and the ratio of
 *   the two times is printed. Four times the text takes about four times as long in linear
 *   time, sixteen in square.
 * - Trees: 12,000 short and 300 long generated inputs are parsed with and without the
 *   extension, with the reader's extensions and with the note analysis's, and must give the
 *   same tree.
 *
 * The tests run a small part of both. This script is not part of the test suite and CI does not
 * run it. Run it alone on the machine:
 *
 *   node scripts/inline-linearity.ts [--small 32] [--large 128] [--runs 3] [--bound 8]
 *     [--only time|trees]
 *
 * It exits with code 1 when a ratio is over the bound or a tree differs.
 */
import { parseArgs } from 'node:util';
import { analyzeNote } from '../src/lib/markdown/extract.ts';
import {
	differences,
	generatedInputs,
	ROWS,
	rowText,
	type Row
} from '../src/lib/markdown/linear-inline-cases.ts';
import { noteLinkTargets } from '../src/lib/markdown/render.ts';

const { values: args } = parseArgs({
	options: {
		small: { type: 'string', default: '32' },
		large: { type: 'string', default: '128' },
		runs: { type: 'string', default: '3' },
		bound: { type: 'string', default: '8' },
		only: { type: 'string', default: 'time,trees' }
	}
});
const small = Number(args.small);
const large = Number(args.large);
const runs = Number(args.runs);
const bound = Number(args.bound);
const only = args.only.split(',');

function time(markdown: string): number {
	const start = performance.now();
	noteLinkTargets(markdown, 'Here.md');
	analyzeNote(markdown, 'Here.md');
	return performance.now() - start;
}

/** The best of `runs` times of the row at each size, and the ratio of the large to the small. */
function measure(row: Row): { small: number; large: number; ratio: number } {
	let fast = Infinity;
	let slow = Infinity;
	for (let run = 0; run < runs; run++) {
		fast = Math.min(fast, time(rowText(row, small)));
		slow = Math.min(slow, time(rowText(row, large)));
	}
	return { small: fast, large: slow, ratio: slow / Math.max(fast, 5) };
}

let failed = false;

if (only.includes('time')) {
	console.log(`time: ${small} KB against ${large} KB, best of ${runs}, bound ${bound}`);
	for (const row of ROWS) {
		const { small: fast, large: slow, ratio } = measure(row);
		const over = ratio > bound;
		if (over) failed = true;
		console.log(
			`${over ? 'OVER' : 'ok  '} ${ratio.toFixed(1).padStart(6)}  ${fast.toFixed(0).padStart(6)} ms  ${slow.toFixed(0).padStart(6)} ms  ${JSON.stringify(row.before + row.unit)}`
		);
	}
}

if (only.includes('trees')) {
	const inputs = generatedInputs(12_000, 300);
	for (const reader of [true, false]) {
		const found = differences(inputs, reader);
		if (found.length > 0) failed = true;
		console.log(
			`trees (${reader ? "the reader's extensions" : "the note analysis's extensions"}): ${found.length} of ${inputs.length} differ`
		);
		for (const line of found.slice(0, 5)) console.log(`  ${line}`);
	}
}

process.exitCode = failed ? 1 : 0;
