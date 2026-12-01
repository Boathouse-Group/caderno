import { describe, expect, it, vi } from 'vitest';
import { unified, type Processor } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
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

/** A note of mixed markdown, about `size` characters, the same each run. */
function mixedNote(size: number): string {
	let seed = 1;
	const random = () => {
		seed = (seed * 1664525 + 1013904223) >>> 0;
		return seed / 2 ** 32;
	};
	const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)];
	const words =
		'the plan team week ship review roadmap client design server cache render link table code list task meeting decision question data page'.split(
			' '
		);
	const sentence = () => {
		const out: string[] = [];
		for (let i = 6 + Math.floor(random() * 14); i > 0; i--) {
			const r = random();
			if (r < 0.04)
				out.push(`[[${pick(['Roadmap', 'People/Ana', 'Missing'])}${r < 0.01 ? '#Goals' : ''}]]`);
			else if (r < 0.06) out.push(`[doc](${pick(['https://example.com', 'Other.md', '#Goals'])})`);
			else if (r < 0.08) out.push(`**${pick(words)}**`);
			else if (r < 0.1) out.push(`\`${pick(words)}()\``);
			else if (r < 0.11) out.push(`#${pick(['project/alpha', 'idea'])}`);
			else if (r < 0.115) out.push(`==${pick(words)}==`);
			else if (r < 0.118) out.push(`$x^${Math.floor(random() * 9)}$`);
			else out.push(pick(words));
		}
		return `${out.join(' ')}.`;
	};
	const blocks: (() => string)[] = [
		() => `## ${pick(words)} ${pick(words)}`,
		() => `${sentence()} ${sentence()} ${sentence()}`,
		() => `${sentence()} ${sentence()}`,
		() => [1, 2, 3].map(() => `- ${random() < 0.3 ? '[ ] ' : ''}${sentence()}`).join('\n'),
		() =>
			`\`\`\`ts\nconst a = ${Math.floor(random() * 100)};\nfunction f(x: number) {\n  return x * 2;\n}\n\`\`\``,
		() => `| a | b |\n|---|---|\n| ${pick(words)} | [[Roadmap]] |\n| ${pick(words)} | 2 |`,
		() => `> [!${pick(['note', 'tip', 'warning'])}] ${pick(words)}\n> ${sentence()}`,
		() => `$$\n\\frac{1}{${1 + Math.floor(random() * 5)}}\n$$`,
		() =>
			`${sentence()} A footnote[^1] and an inline one^[${pick(words)}]. ^b${Math.floor(random() * 1e6)}`
	];
	let note = '# Mixed note\n\n';
	while (note.length < size - 100) note += `${pick(blocks)()}\n\n`;
	return `${note}[^1]: The footnote.\n`;
}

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
