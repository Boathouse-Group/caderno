import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import { inlineFootnoteFromMarkdown } from 'mdast-util-inline-footnote';
import type { Nodes } from 'mdast';
import { inlineFootnote } from './inline-footnote';

/** Inputs with `^[]`, which is text. */
const EMPTY = ['a ^[] b', '^[]', ']^[]^[]^[', '[^[]]', '^[]x]', '^[]^[x]'];

/** Inputs with where each footnote in them starts and ends, outer first. */
const SPANS: [string, [number, number][]][] = [
	['a ^[x] b', [[2, 6]]],
	[
		'a ^[x ^[y] z] b',
		[
			[2, 13],
			[6, 10]
		]
	],
	['^[\nx\n]', [[0, 6]]],
	['a ^[\nx\n] b', [[2, 8]]],
	['^[\nx\n] b', [[0, 6]]],
	['a ^[\nx\n]', [[2, 8]]],
	['a\n^[\nb\n]\nc', [[2, 8]]],
	['^[x\n]', [[0, 5]]],
	['^[\nx]', [[0, 5]]],
	['^[\n]', [[0, 4]]],
	['a ^[x\ny\nz] b', [[2, 10]]],
	['^[\r\nx\r\n]', [[0, 8]]],
	['^[\rx\r]', [[0, 6]]],
	['x^[\n*a\nb*\n]y', [[1, 11]]],
	['> ^[a\n> b\n> c]', [[2, 14]]],
	['- ^[a\n  b\n  c]', [[2, 14]]],
	[
		'a ^[b ^[c\nd\ne] f\ng] h',
		[
			[2, 19],
			[6, 14]
		]
	],
	[
		'a ^[b ^[\r\nc\r\n]\r\n] d',
		[
			[2, 17],
			[6, 14]
		]
	],
	['^[a\n\nb]', []],
	['^[\n\n]', []]
];

const INPUTS = [...EMPTY, ...SPANS.map(([markdown]) => markdown)];

function parse(markdown: string) {
	return unified()
		.use(remarkParse)
		.use(function () {
			const data = this.data();
			(data.micromarkExtensions ??= []).push(inlineFootnote());
			(data.fromMarkdownExtensions ??= []).push(inlineFootnoteFromMarkdown());
		})
		.parse(markdown);
}

function footnotes(markdown: string): number {
	return JSON.stringify(parse(markdown)).split('"inlineFootnote"').length - 1;
}

/** Where each footnote starts and ends, by offset, in document order. */
function spans(markdown: string): [number, number][] {
	const found: [number, number][] = [];
	const walk = (node: Nodes) => {
		if (node.type === 'inlineFootnote' && node.position)
			found.push([node.position.start.offset ?? -1, node.position.end.offset ?? -1]);
		if ('children' in node) for (const child of node.children) walk(child);
	};
	walk(parse(markdown));
	return found;
}

describe('the inline footnote syntax', () => {
	it('reads `^[]` as text', () => {
		for (const markdown of EMPTY)
			expect(footnotes(markdown), markdown).toBe(markdown.includes('^[x]') ? 1 : 0);
		expect(footnotes('a ^[x] b ^[ ]')).toBe(2);
	});

	it('reads where each footnote starts and ends', () => {
		for (const [markdown, expected] of SPANS)
			expect(spans(markdown), JSON.stringify(markdown)).toEqual(expected);
	});

	it('reads these inputs the same in the production build of micromark', () => {
		// Vitest resolves the development build; a child `node` with the default conditions
		// loads the build the server runs.
		const extension = new URL('./inline-footnote.ts', import.meta.url).href;
		const script = `
			import { unified } from 'unified';
			import remarkParse from 'remark-parse';
			import { inlineFootnoteFromMarkdown } from 'mdast-util-inline-footnote';
			const { inlineFootnote } = await import(${JSON.stringify(extension)});
			const processor = unified().use(remarkParse).use(function () {
				this.data().micromarkExtensions = [inlineFootnote()];
				this.data().fromMarkdownExtensions = [inlineFootnoteFromMarkdown()];
			});
			const trees = ${JSON.stringify(INPUTS)}.map((markdown) => processor.parse(markdown));
			process.stdout.write(JSON.stringify(trees));
		`;
		const env = { ...process.env };
		delete env.NODE_OPTIONS;
		const child = spawnSync(
			process.execPath,
			['--no-warnings', '--input-type=module', '--eval', script],
			{
				cwd: fileURLToPath(new URL('../../..', import.meta.url)),
				env,
				timeout: 5000,
				encoding: 'utf8'
			}
		);
		expect(child.error).toBeUndefined();
		expect(child.stderr).toBe('');
		expect(JSON.parse(child.stdout)).toEqual(JSON.parse(JSON.stringify(INPUTS.map(parse))));
	});
});
