import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeNote } from '#lib/markdown/extract.ts';
import { textHeadings } from './editor-outline.ts';
import { outlineLevels } from './outline.ts';

describe('the headings of the text being edited', () => {
	const words = (content: string) => textHeadings(content).map((h) => h.text);

	it('gives the depth, the words and the line of each heading', () => {
		const note =
			'# Kitchen\n\nText.\n\n## Worktop\n\nBudget\n------\n\n> ### In a quote\n\n###### Last';
		expect(textHeadings(note)).toEqual([
			{ depth: 1, text: 'Kitchen', line: 1 },
			{ depth: 2, text: 'Worktop', line: 5 },
			{ depth: 2, text: 'Budget', line: 7 },
			{ depth: 3, text: 'In a quote', line: 10 },
			{ depth: 6, text: 'Last', line: 12 }
		]);
	});

	it('takes nothing from the front matter, code or comments, and keeps the line numbers', () => {
		const note =
			'---\ntitle: Plan\n# a comment\n---\n\n```sh\n# not a heading\n```\n\n    # code\n\n#tag\n\n## Real';
		expect(textHeadings(note)).toEqual([{ depth: 2, text: 'Real', line: 14 }]);
		expect(textHeadings(note.replaceAll('\n', '\r\n'))).toEqual([
			{ depth: 2, text: 'Real', line: 14 }
		]);
	});

	it('gives the words the reader shows, without the marks', () => {
		expect(
			words(
				[
					'## A **bold** and _soft_ `code` ~~old~~ word ##',
					'## See [[Budget 2027|the budget]] and [[Plan#Dates]] and [[Home]]',
					'## A [link](https://example.com "title") here',
					'## Two \\* stars, ==marked==, $E=mc^2$ and a note[^1]',
					'## With an id ^block-1',
					'## snake_case and 2 * 3',
					'## - 1. # Not a list',
					'> Two\n> lines\n> ---',
					'[^1]: Later.'
				].join('\n\n')
			)
		).toEqual([
			'A bold and soft code old word',
			'See the budget and Plan › Dates and Home',
			'A link here',
			'Two * stars, marked, E=mc^2 and a note',
			'With an id ^block-1',
			'snake_case and 2 * 3',
			'- 1. # Not a list',
			'Two lines'
		]);
	});

	it('leaves out what a comment hides, and keeps the line numbers', () => {
		const note =
			'%%\n# Hidden\n%%\n\n## A %%not this%% title\n\n`%%`\n\n## Real\n\n```\n%%\n```\n\n## Last\n\n%%\n\n## Open';
		expect(textHeadings(note)).toEqual([
			{ depth: 2, text: 'A title', line: 5 },
			{ depth: 2, text: 'Real', line: 9 },
			{ depth: 2, text: 'Last', line: 15 }
		]);
	});

	it.each([
		'Code `a\n%% b` here.',
		'Math $a %% b$ here.',
		'$$\na %% b\n$$',
		'```\n%%\n```',
		'A price of $5 and `%%`.'
	])('takes the comment mark in %j as text', (text) => {
		expect(words(`${text}\n\n## One\n\n## Two`)).toEqual(['One', 'Two']);
	});

	it('leaves out a heading without words', () => {
		expect(textHeadings('#\n\n## \n\n## One')).toEqual([{ depth: 2, text: 'One', line: 5 }]);
	});

	it('finds the headings the note analysis finds, in every page of the wiki', () => {
		const wiki = join(import.meta.dirname, '../../../wiki');
		const pages = readdirSync(wiki, { recursive: true, encoding: 'utf8' }).filter((path) =>
			path.endsWith('.md')
		);
		expect(pages.length).toBeGreaterThan(100);
		for (const path of pages) {
			const content = readFileSync(join(wiki, path), 'utf8');
			const places = (list: { depth: number; line: number }[]) =>
				list.map(({ depth, line }) => `${depth}:${line}`);
			expect(places(textHeadings(content)), path).toEqual(places(analyzeNote(content).headings));
		}
	});

	it('reads many headings, and a very long one, in linear time', () => {
		const links = '[[a|b]] *c* '.repeat(20_000);
		const started = performance.now();
		expect(textHeadings('## Title [[a|b]]\n\n'.repeat(14_000))).toHaveLength(14_000);
		expect(textHeadings(`# ${links}`)).toHaveLength(1);
		expect(textHeadings(`# One\n\n${links}`)).toHaveLength(1);
		expect(textHeadings(`# One\n\n${'%%a%% `b` '.repeat(20_000)}`)).toHaveLength(1);
		expect(textHeadings(`# One\n\n${'`'.repeat(100_000)} %%`)).toHaveLength(1);
		expect(textHeadings(`# One\n\n%% ${'` '.repeat(100_000)}`)).toHaveLength(1);
		expect(textHeadings('## $[=^\n\n'.repeat(14_000))).toHaveLength(14_000);
		expect(performance.now() - started).toBeLessThan(3000);
	});
});

describe('the indent of each heading', () => {
	const levels = (...depths: number[]) =>
		outlineLevels(depths.map((depth) => ({ depth, text: 'x' })));

	it('counts the headings that hold it', () => {
		expect(levels(1, 2, 3, 2, 1)).toEqual([0, 1, 2, 1, 0]);
	});

	it('gives no room to a level the note never uses or skips', () => {
		expect(levels(2, 3, 2)).toEqual([0, 1, 0]);
		expect(levels(2, 4, 3, 2)).toEqual([0, 1, 1, 0]);
		expect(levels(3, 2, 3)).toEqual([0, 0, 1]);
	});
});
