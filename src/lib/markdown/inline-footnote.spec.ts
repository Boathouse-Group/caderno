import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import { inlineFootnoteFromMarkdown } from 'mdast-util-inline-footnote';
import { inlineFootnote } from './inline-footnote';

/** Inputs with `^[]`, which is text. */
const EMPTY = ['a ^[] b', '^[]', ']^[]^[]^[', '[^[]]', '^[]x]', '^[]^[x]'];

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

describe('the inline footnote syntax', () => {
	it('reads `^[]` as text', () => {
		for (const markdown of EMPTY)
			expect(footnotes(markdown), markdown).toBe(markdown.includes('^[x]') ? 1 : 0);
		expect(footnotes('a ^[x] b ^[ ]')).toBe(2);
	});

	it('reads `^[]` as text in the production build of micromark', () => {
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
			for (const markdown of ${JSON.stringify(EMPTY)}) processor.parse(markdown);
			process.stdout.write('parsed');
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
		expect(child.stdout).toBe('parsed');
	});
});
