import { describe, expect, it } from 'vitest';
import { plainWords, startsWithTitle } from './lead-title.ts';

describe('a text that starts with its title', () => {
	it.each([
		['# Plano\n\nTexto', 'Plano', true],
		['---\ntags: [a]\n---\n\n# Plano da **casa** #\n', 'Plano da casa', true],
		['---\r\ntags: [a]\r\n---\r\n# Plano\r\n', 'Plano', true],
		['---\ntitle: Outro nome\n---\n\n# Plano', 'Outro nome', false],
		['\n\n# Plano', 'Plano', true],
		['# a_b_c', 'a_b_c', true],
		['# 5 * 3 * 2', '5 * 3 * 2', true],
		['# A &amp; B', 'A & B', true],
		['# [Ligação](https://example.org) e fim', 'Ligação e fim', true],
		['# Nota[^1]', 'Nota', true],
		['Texto\n\n# Plano', 'Plano', false],
		['## Plano', 'Plano', false],
		['#Plano', 'Plano', false],
		['', 'Plano', false]
	])('%j', (markdown, title, starts) => {
		expect(startsWithTitle(markdown, title)).toBe(starts);
	});

	it('is quick to find in a line of spaces', () => {
		const start = performance.now();
		expect(startsWithTitle(`# a${' '.repeat(200_000)}b`, 'ab')).toBe(true);
		expect(performance.now() - start).toBeLessThan(200);
	});
});

describe('the words of a line', () => {
	it.each([
		['Ver **o** [[Plano|plano]] e [[Casa]]', 'Ver o plano e Casa'],
		['`a` [site](https://example.org) ==b==', 'a site b']
	])('%j', (markdown, words) => {
		expect(plainWords(markdown)).toBe(words);
	});
});
