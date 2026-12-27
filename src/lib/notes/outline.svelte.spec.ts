import { afterEach, describe, expect, it } from 'vitest';
import { renderInBrowser } from '#lib/markdown/browser/render-in-browser.ts';
import { NO_CONTEXT } from '#lib/markdown/render-data.ts';
import { rendererWords } from '#lib/markdown/words.ts';
import { textHeadings } from './editor-outline.ts';
import { readerHeadings } from './outline.ts';

/** The headings the list shows while reading. */
async function onThePage(content: string): Promise<string[]> {
	const words = { words: rendererWords() };
	const result = await renderInBrowser({ content, context: NO_CONTEXT, words });
	if (result.status !== 'rendered') throw new Error(result.status);
	const reader = document.createElement('div');
	reader.innerHTML = result.html;
	document.body.append(reader);
	return readerHeadings(reader).map(({ text }) => text);
}

afterEach(() => document.body.replaceChildren());

/** A heading's markdown and the words the list has for it. */
const HEADINGS: [string, string][] = [
	['A **bold**, _soft_ and `code` ~~old~~ word', 'A bold, soft and code old word'],
	['[Draft] Plan', '[Draft] Plan'],
	['[Draft][] and [the plan][late]', '[Draft][] and [the plan][late]'],
	['The [site] and [its page][site]', 'The site and its page'],
	['A [link](https://example.com "title") here', 'A link here'],
	['https://example.com/a', 'https://example.com/a'],
	['See <https://example.com/b>', 'See https://example.com/b'],
	['Prices $5 and $6', 'Prices $5 and $6'],
	['From $5 to $10', 'From $5 to $10'],
	['Energy $E=mc^2$ and $\\frac{1}{2}$', 'Energy E=mc^2 and \\frac{1}{2}'],
	['CO<sup>2</sup> and H<sub>2</sub>O', 'CO2 and H2O'],
	['A note[^1], one here^[like this] and one lost[^2]', 'A note, one here and one lost[^2]'],
	['==Marked **twice**== and a == b', 'Marked twice and a == b'],
	['==[Doc](https://example.com/?id=1)== and ==x=y==', 'Doc and x=y'],
	['A note in a quote[^q]', 'A note in a quote'],
	['Dates: [[#Dates]]', 'Dates: Dates'],
	['Salt &amp; pepper &#169; 1 &lt; 2', 'Salt & pepper © 1 < 2'],
	['Map<String> and a<br>b, <u>c</u> and <sup>d', 'Map<String> and a b, c and <sup>d'],
	['[[Budget 2027|The budget]], [[Plan#Dates]] and [[Home]]', 'The budget, Plan › Dates and Home'],
	['Code `[[a]] $b$ ==c== %%d%%`', 'Code [[a]] $b$ ==c== %%d%%'],
	['Two \\* stars and \\$5', 'Two * stars and $5'],
	['Shown %%hidden%% again', 'Shown again'],
	['snake_case and 2 * 3 = 6', 'snake_case and 2 * 3 = 6'],
	['With an id ^block-1', 'With an id ^block-1']
];
const DEFINITIONS = '[site]: https://example.com\n\n[^1]: The note.\n\n> [^q]: Quoted.\n';

describe('the outline while reading and while editing', () => {
	it.each(HEADINGS)('has the same words for %s', async (markdown, words) => {
		const note = `Text.\n\n## ${markdown}\n\n${DEFINITIONS}`;
		expect({
			reading: await onThePage(note),
			editing: textHeadings(note).map(({ text }) => text)
		}).toEqual({ reading: [words], editing: [words] });
	});
});
