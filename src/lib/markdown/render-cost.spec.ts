import { describe, expect, it, vi } from 'vitest';
import { unified, type Processor } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { mixedNote } from './mixed-note';
import { noteLinkTargets, renderNote, type EmbeddedNote } from './render';
import { rendererWords } from './words';

/**
 * The cost of the note page (decision 0139): its note is parsed once, and the page costs a
 * small multiple of a bare parse of the same note, measured in the same run.
 */

const parses = vi.hoisted(() => ({ count: 0, prepared: 0 }));

// Counts the runs of the first stage's last step: one per prepared tree.
vi.mock('./obsidian.ts', async (importOriginal) => {
	const original = await importOriginal<typeof import('./obsidian.ts')>();
	return {
		...original,
		remarkObsidianBlocks: (...args: Parameters<typeof original.remarkObsidianBlocks>) => {
			const step = original.remarkObsidianBlocks(...args);
			return (...run: Parameters<typeof step>) => {
				parses.prepared++;
				return step(...run);
			};
		}
	};
});

vi.mock('remark-parse', async (importOriginal) => {
	const original = (await importOriginal<typeof import('remark-parse')>()).default;
	function countedParse(this: Processor, ...args: Parameters<typeof original>) {
		original.apply(this, args);
		const parser = this.parser;
		if (parser) {
			this.parser = (document, file) => {
				parses.count++;
				return parser(document, file);
			};
		}
	}
	return { default: countedParse };
});

const words = rendererWords('en');
const title = 'Mixed note';
const path = 'Notes/Here.md';
const resolveLink = (target: string) => (target === 'Missing' ? null : `/notes/${target}`);

/** The note page's two steps in the worker: the targets, then the render. */
function page(content: string, embed?: (target: string) => EmbeddedNote | null): string {
	noteLinkTargets(content, path, { title, words });
	return renderNote(content, { path, title, words, resolveLink, embed });
}

describe('the cost of the note page', () => {
	it('parses and prepares each note of a page once, its targets read from that tree', () => {
		const box = 'The box with [[Roadmap]].';
		parses.count = 0;
		parses.prepared = 0;
		noteLinkTargets('Text ![[Box]] and [[Roadmap]].', path, { title, words });
		noteLinkTargets(box, 'Box.md', { words });
		const html = renderNote('Text ![[Box]] and [[Roadmap]].', {
			path,
			title,
			words,
			resolveLink,
			embed: (target) =>
				target === 'Box'
					? { path: 'Box.md', href: '/notes/Box.md', content: box, resolveLink }
					: null
		});
		expect(html).toContain('note-embed');
		expect(parses.count).toBe(2);
		expect(parses.prepared).toBe(2);
	});

	it('parses the note once when no targets pass came before', () => {
		parses.count = 0;
		renderNote(mixedNote(5_000), { path, title, words, resolveLink });
		expect(parses.count).toBe(1);
	});

	it('gives the same HTML with and without the targets pass', () => {
		const note = mixedNote(20_000);
		expect(page(note)).toBe(renderNote(note, { path, title, words, resolveLink }));
	});

	/*
	 * Times are a ratio to a bare parse (remark-parse and remark-gfm) of the same note in the
	 * same run, so a slow runner slows both. The two alternate, so a noisy moment hits both, and
	 * each is the fastest of several runs: noise only adds time. The page measures about 1.4 bare
	 * parses, and 2.2 when it parses its note twice; the count of parses above catches that case
	 * exactly, and this bound a page that grows by about 80 % in any other way.
	 */
	it('costs at most 2.5 bare parses of the same note', () => {
		const note = mixedNote(100_000);
		const bare = unified().use(remarkParse).use(remarkGfm);
		const time = (run: () => void) => {
			const start = performance.now();
			run();
			return performance.now() - start;
		};
		page(note);
		bare.parse(note);
		let parse = Infinity;
		let total = Infinity;
		for (let i = 0; i < 9; i++) {
			parse = Math.min(
				parse,
				time(() => bare.parse(note))
			);
			total = Math.min(
				total,
				time(() => page(note))
			);
		}
		expect(total / parse).toBeLessThan(2.5);
	}, 180_000);
});
