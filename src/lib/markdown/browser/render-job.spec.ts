import { unified } from 'unified';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as engines from './engines.ts';
import { analyzeNote } from '../extract.ts';
import { corpus } from './corpus.ts';
import { PartNotLoaded, renderJob } from './render-job.ts';
import * as titlePart from './title.ts';
// The parts a render loads on demand. Loaded here, they take none of a test's time limit.
import './math.ts';
import './prism.ts';

afterEach(() => {
	vi.restoreAllMocks();
});

const WORDS = { words: { copy: 'Copy', copied: 'Copied' } } as never;

function input(content: string) {
	return { content, context: { path: 'Note.md', notes: new Map() }, words: WORDS };
}

describe('renderJob', () => {
	it('names a part that does not load, so the page can tell it from a failed render', async () => {
		vi.spyOn(engines, 'lacks').mockReturnValue(true);
		vi.spyOn(engines, 'load').mockRejectedValue(new TypeError('import failed'));
		const loading = vi.fn();
		const render = renderJob(
			{ content: 'Energy $E=mc^2$.', context: { path: 'Note.md', notes: new Map() }, words: WORDS },
			loading
		);
		await expect(render).rejects.toBeInstanceOf(PartNotLoaded);
		await expect(render).rejects.toHaveProperty('name', 'PartNotLoaded');
		// The wait for the part ends either way.
		expect(loading.mock.calls).toEqual([[true], [false]]);
	});
});

describe('the title a render gives', () => {
	const TEXTS = [
		'---\ntitle: From the front matter\n---\n# A heading',
		'---\ntitle: 42\n---\n# A number is no title',
		'---\ntags: [a]\n---\nNo title at all.',
		'---\n: not yaml [\n---\n# Broken front matter',
		'Text first\n\n## Second level\n\n# First level',
		'%% # A heading in a comment %%\n\n# After it',
		'# Title with [[Link]] and **bold**'
	];

	it("is the server's title for the same text, from its write's parse", async () => {
		const base = corpus()[0];
		for (const note of [...corpus(), ...TEXTS.map((content) => ({ ...base, content }))]) {
			const rendered = await renderJob({ ...note, titleOf: 'Folder/Plan.md' });
			expect(rendered.title, note.content).toBe(analyzeNote(note.content, 'Folder/Plan.md').title);
		}
	});

	it('reads the title only when the page asks for it', async () => {
		const title = vi.spyOn(titlePart, 'noteTitle');
		await renderJob(input('# A'));
		expect(title).not.toHaveBeenCalled();
		await renderJob({ ...input('# A'), titleOf: 'A.md' });
		expect(title).toHaveBeenCalledOnce();
	});

	it('shows the title once: the leading heading that holds it is left out, as on the note page', async () => {
		await expect(
			renderJob({ ...input('# Second title\n\nWords.'), titleOf: 'Plan.md' })
		).resolves.toEqual({ html: '<p>Words.</p>', title: 'Second title' });
		// Another heading stays, and so does a first heading when the front matter gives the title.
		const later = await renderJob({ ...input('Words.\n\n# Second title'), titleOf: 'Plan.md' });
		expect(later.title).toBe('Second title');
		expect(later.html).toContain('<h1');
		const { html } = await renderJob({
			...input('---\ntitle: From the front matter\n---\n# A heading\n\nWords.'),
			titleOf: 'Plan.md'
		});
		expect(html).toContain('A heading');
		// The same text asked for with no title keeps its heading.
		expect((await renderJob(input('# Second title\n\nWords.'))).html).toContain('Second title');
	});

	it('parses the text once, for its title and its render', async () => {
		const text = '# A title $x$\n\nWords $x$.';
		const parse = vi.spyOn(Object.getPrototypeOf(unified()), 'parse');
		const parsed = () => parse.mock.calls.map(([source]) => source as string);
		await renderJob({ ...input(text), titleOf: 'Plan.md' });
		// The text once; the heading alone, to read it as the server does.
		expect(parsed()).toEqual([text, '# A title $x$']);
		parse.mockClear();
		await renderJob(input(text));
		expect(parsed()).toEqual([text]);
	});

	it('gives the title before the render, so a render that fails still has it', async () => {
		vi.spyOn(engines, 'lacks').mockReturnValue(true);
		vi.spyOn(engines, 'load').mockRejectedValue(new TypeError('import failed'));
		const titles: string[] = [];
		await expect(
			renderJob(
				{ ...input('# Plan B\n\nEnergy $E=mc^2$.'), titleOf: 'Plan.md' },
				undefined,
				(title) => titles.push(title)
			)
		).rejects.toBeInstanceOf(PartNotLoaded);
		expect(titles).toEqual(['Plan B']);
	});

	it('comes with the HTML only when the page asks for it', async () => {
		const text = '---\ntitle: Plan B\n---\nBody.';
		await expect(renderJob(input(text))).resolves.toEqual({ html: '<p>Body.</p>' });
		await expect(renderJob({ ...input(text), titleOf: 'Plan.md' })).resolves.toEqual({
			html: '<p>Body.</p>',
			title: 'Plan B'
		});
		await expect(renderJob({ ...input('Body.'), titleOf: 'Folder/Plan.md' })).resolves.toEqual({
			html: '<p>Body.</p>',
			title: 'Plan'
		});
	});
});
