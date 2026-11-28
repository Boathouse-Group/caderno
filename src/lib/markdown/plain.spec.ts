import { describe, expect, it } from 'vitest';
import { excerptLine, excerptParts, MATCH_END, MATCH_START, plainText } from './plain';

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
