import { describe, expect, it } from 'vitest';
import { analyzeNote } from './extract';
import {
	analyzeWithPlainText,
	excerptLine,
	excerptParts,
	MATCH_END,
	MATCH_START,
	plainText,
	unparsedExcerptText
} from './plain';

describe('a note as plain text, for search excerpts', () => {
	it('drops the front matter and every markdown symbol', () => {
		const note = [
			'---',
			'tags: [casa]',
			'estado: em curso',
			'---',
			'# Obras na **cozinha**',
			'',
			'Ver [o orçamento](https://example.test/o) e [[Plano#Datas|o plano]] ou [[Ideias]].',
			'',
			'- [ ] Pedir *três* orçamentos',
			'- [x] Medir a ~~sala~~ cozinha',
			'',
			'> Uma citação com `código`.',
			'',
			'```js',
			'const x = 1;',
			'```',
			'',
			'| Opção | Preço |',
			'| --- | --- |',
			'| A | 1000 |',
			'',
			'![Planta](https://example.test/p.png) <!-- nota escondida --> <b>negrito</b>',
			'',
			'---',
			'',
			'Fim.'
		].join('\n');
		const text = plainText(note);
		expect(text).not.toMatch(/tags|estado|[#*_~`|>[\]]|---|```|<!--|https?:/);
		expect(text).toContain('Obras na cozinha');
		expect(text).toContain('Ver o orçamento e o plano ou Ideias.');
		expect(text).toContain('Pedir três orçamentos');
		expect(text).toContain('Medir a sala cozinha');
		expect(text).toContain('Uma citação com código.');
		expect(text).toContain('const x = 1;');
		expect(text).toContain('Opção Preço');
		expect(text).toContain('A 1000');
		expect(text).toContain('Planta');
		expect(text).toContain('negrito');
		expect(text).not.toContain('nota escondida');
		// Blocks never run into each other.
		expect(text.split('\n')[0]).toBe('Obras na cozinha');
	});

	it('removes the characters the search uses as markers', () => {
		expect(plainText(`a${MATCH_START}b${MATCH_END}c`)).toBe('abc');
	});

	it('comes with the analysis from one parse, the same as each on its own', () => {
		const note = '---\ntags: [a]\n---\n# H\n\n**b** [[T#P|alias]] #c\n\n## Sub\n\n- [ ] `x`\n';
		expect(analyzeWithPlainText(note, 'n.md')).toEqual({
			...analyzeNote(note, 'n.md'),
			plainText: plainText(note)
		});
	});
});

describe('the excerpt text of a note without a stored plain text', () => {
	it('is the markdown after the front matter, without a parse, with no markers', () => {
		expect(
			unparsedExcerptText(
				`---\ndescription: d\n---\n# **Bold**, *em*, 2*3 ${MATCH_START}x${MATCH_END}\n`
			)
		).toBe('# **Bold**, *em*, 2*3 x');
		expect(unparsedExcerptText('no front matter')).toBe('no front matter');
	});

	it('gives an excerpt line with no `**` outside a match, as a stored plain text does', () => {
		const fallback = unparsedExcerptText('# **Bold**, *em*, ***both*** and 2*3 needle');
		expect(fallback).toContain('**Bold**');
		const stored = plainText('f(**kwargs) and \\*\\*not bold\\*\\* and `a **b`');
		expect(stored).toContain('**kwargs');
		for (const text of [fallback, stored]) {
			const line = excerptLine([
				{ text: `${text} `, match: false },
				{ text: 'needle', match: true }
			]);
			expect(line.endsWith(' **needle**')).toBe(true);
			// Every star of the text is escaped: what is left, once the escapes and the one match
			// are removed, has no star.
			expect(line.slice(0, -'**needle**'.length).replaceAll('\\*', '')).not.toContain('*');
		}
		expect(excerptLine([{ text: '**a** *b*', match: false }])).toBe('\\*\\*a\\*\\* \\*b\\*');
	});

	it('escapes a backslash outside a match, so it cannot escape the marker of a match', () => {
		const line = excerptLine([
			{ text: 'path C:\\', match: false },
			{ text: 'needle', match: true },
			{ text: ' and \\* here', match: false }
		]);
		expect(line).toBe('path C:\\\\**needle** and \\\\\\* here');
	});

	it('escapes a star and a backslash inside a match, so a match cannot break the marker', () => {
		expect(excerptLine([{ text: '/q*', match: true }])).toBe('**/q\\***');
		expect(excerptLine([{ text: 'a\\b', match: true }])).toBe('**a\\\\b**');
		const parts = [
			{ text: 'a**b', match: true },
			{ text: ' c', match: false }
		];
		expect(excerptLine(parts)).toBe('**a\\*\\*b** c');
	});
});

describe('excerpt parts', () => {
	it('mark the matches and keep the rest as plain text on one line', () => {
		const parts = excerptParts(`O ${MATCH_START}orçamento${MATCH_END}\nda cozinha`);
		expect(parts).toEqual([
			{ text: 'O ', match: false },
			{ text: 'orçamento', match: true },
			{ text: ' da cozinha', match: false }
		]);
		expect(excerptLine(parts)).toBe('O **orçamento** da cozinha');
		expect(excerptParts(`${MATCH_START}a${MATCH_END} b`)).toEqual([
			{ text: 'a', match: true },
			{ text: ' b', match: false }
		]);
	});
});
