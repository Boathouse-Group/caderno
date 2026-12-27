import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { frontMatterEnd } from './front-matter.ts';
import { obsidianSyntax } from './syntax.ts';

/** The parts of a text the parser gives `name` to. */
function parts(doc: string, name: string): string[] {
	const state = EditorState.create({
		doc,
		extensions: markdown({ base: markdownLanguage, extensions: [obsidianSyntax] })
	});
	const out: string[] = [];
	ensureSyntaxTree(state, doc.length, 5_000)?.iterate({
		enter: (node) => {
			if (node.name === name) out.push(doc.slice(node.from, node.to));
		}
	});
	return out;
}

describe("Obsidian's syntax in the editor", () => {
	it.each([
		[
			'NoteLink',
			'ver [[Plano]] e ![[Casa#Obras|a casa]] e [[]]',
			['[[Plano]]', '![[Casa#Obras|a casa]]']
		],
		['NoteLink', '`[[Plano]]` e [x](y)', []],
		['Highlight', 'a ==b c== d == e ==', ['==b c==']],
		['InlineMath', 'de $5 a $10, $a^2$ e $$b$$', ['$a^2$', '$$b$$']],
		['Footnote', 'nota[^1] e ^[aqui]', ['[^1]', '^[aqui]']],
		['Tag', '#obra e a#b e #a/b-c e #1', ['#obra', '#a/b-c']],
		['Hidden', 'a %%b%% c', ['%%b%%']],
		['BlockMath', 'a\n\n$$\nx\n\ny\n$$\n\nb', ['$$\nx\n\ny\n$$']],
		['BlockMath', '> $$\n> x\n> $$\n\nb', ['$$\n> x\n> $$']],
		['Strikethrough', '~a~ e ~~b~~ e ~ c ~', ['~a~', '~~b~~']]
	])('%s in %j', (name, doc, found) => {
		expect(parts(doc, name)).toEqual(found);
	});

	it('takes the front matter as one part, whatever is in it', () => {
		const doc = '---\nnota: |\n  ```\n  $$\n---\n# Obras\n';
		expect(parts(doc, 'FrontMatter')).toEqual(['---\nnota: |\n  ```\n  $$\n---']);
		expect(parts(doc, 'ATXHeading1')).toEqual(['# Obras']);
		expect(parts('---\n\nTexto', 'FrontMatter')).toEqual([]);
		expect(parts('---\n\nTexto', 'HorizontalRule')).toEqual(['---']);
	});

	it('finds where the front matter ends', () => {
		const end = (doc: string) => frontMatterEnd(EditorState.create({ doc }).doc);
		expect(end('---\na: 1\n---\n\nTexto')).toBe(12);
		expect(end('---\n---')).toBe(7);
		expect(end('---\n\nTexto')).toBe(0);
		expect(end('Texto\n---\n')).toBe(0);
	});
});
