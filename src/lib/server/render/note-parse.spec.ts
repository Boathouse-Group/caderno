import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyzeNote } from '#lib/markdown/extract.ts';
import { outlineOf, sectionIn } from '#lib/markdown/sections.ts';
import { logger } from '#lib/server/logger.ts';
import { analyzeInWorker, cutAnalysis, plainTextsInWorker } from './note-parse';
import { renderInWorker, RESOURCE_LIMITS, WORKERS, workerPool } from './note-render';

/** 250 KB of `unit`, the largest note (MAX_NOTE_KB). */
function fill(unit: string): string {
	return unit.repeat(Math.ceil(250_000 / unit.length)).slice(0, 250_000);
}

/**
 * Runs `work` while a timer ticks every 10 ms, and gives the longest the event loop went
 * without a tick: how long the server could not answer anyone else.
 */
async function longestStall<T>(work: () => Promise<T>): Promise<{ result: T; stall: number }> {
	let last = performance.now();
	let stall = 0;
	const timer = setInterval(() => {
		const now = performance.now();
		stall = Math.max(stall, now - last);
		last = now;
	}, 10);
	try {
		const result = await work();
		stall = Math.max(stall, performance.now() - last);
		return { result, stall };
	} finally {
		clearInterval(timer);
	}
}

/**
 * The most the event loop may stall while a note is parsed in a worker: sending the note and
 * taking back its analysis. Well under a second on a CI runner, about 3 times slower than a
 * development machine.
 */
const MAX_STALL_MS = 500;

afterEach(() => {
	vi.restoreAllMocks();
});

describe('notes parse in a worker', () => {
	it('give the same analysis as analyzeNote itself', async () => {
		const note =
			'---\ntags: [a]\ntitle: T\n---\n# H\n\nSee [[Other#Part|alias]] and #b\n\n## Sub\n';
		expect(await analyzeInWorker(note, 'x.md', { logId: 'x' })).toEqual(analyzeNote(note, 'x.md'));
		expect(await plainTextsInWorker(['# H\n\n**bold** [[Other|alias]]', '_b_'], {})).toEqual([
			'H\nbold alias',
			'b'
		]);
	});

	it("make one job of a search's excerpts, cut as a whole", async () => {
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		const run = vi.spyOn(workerPool(), 'run');
		const hits = Array.from({ length: 20 }, (_, i) => `---\na: ${i}\n---\n**hit ${i}**`);
		const texts = await plainTextsInWorker(hits, { owner: 'searcher' });
		expect(texts).toEqual(hits.map((_, i) => `hit ${i}`));
		const jobs = run.mock.calls.map(([job]) => job.kind);
		expect(jobs).toEqual(['plain']);
		expect(run.mock.calls[0][2]).toMatchObject({ priority: 'excerpt', owner: 'searcher' });
		// Past the time limit every excerpt is its markdown, with one log line.
		const slow = [...hits.slice(0, 2), fill('a <!-- b ')];
		const cut = await plainTextsInWorker(slow, { owner: 'searcher', timeLimitMs: 200 });
		expect(cut.slice(0, 2)).toEqual(['**hit 0**', '**hit 1**']);
		expect(warn).toHaveBeenCalledWith({ hits: 3, reason: 'RenderTimeout' }, 'search excerpts cut');
	}, 30_000);

	it('read 250 KB of headings without holding the event loop, sections in linear time', async () => {
		const note = fill('# a\n## b\n### c\n');
		const { result, stall } = await longestStall(() =>
			analyzeInWorker(note, 'h.md', { logId: 'h' })
		);
		expect(stall).toBeLessThan(MAX_STALL_MS);
		const headings = result?.headings ?? [];
		expect(headings).toHaveLength(50_001);
		const last = note.split('\n').length;
		// A section ends before the next heading of its depth or less.
		expect(headings.slice(0, 4).map((h) => [h.line, h.endLine])).toEqual([
			[1, 3],
			[2, 3],
			[3, 3],
			[4, 6]
		]);
		expect(headings.at(-1)?.endLine).toBe(last);
		// The outline and a section path, from those headings, on the event loop.
		const start = performance.now();
		const outline = outlineOf(headings);
		expect(() => sectionIn(headings, 'a > b > c')).toThrow(/^Several sections match/);
		expect(performance.now() - start).toBeLessThan(MAX_STALL_MS);
		expect(outline).toHaveLength(50_001);
	}, 30_000);

	it.each([
		['an unclosed inline <!-- repeated', fill('a <!-- b ')],
		['&a and a line break repeated', fill('&a\n')],
		['an unclosed [[a|b repeated', fill('[[a|b ')],
		['front matter of YAML tags', `---\n${fill('!a ')}\n---\n`]
	])(
		'stop parsing %s at the time limit, without holding the event loop',
		async (_, note) => {
			const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
			// Start a worker first, so the time measured is the parse's.
			await analyzeInWorker('warm', 'warm.md', { logId: 'warm' });
			const timeLimitMs = 2000;
			const start = performance.now();
			const { result, stall } = await longestStall(() =>
				analyzeInWorker(note, 'Shared/Hostile.md', { logId: 'hostile', timeLimitMs })
			);
			const elapsed = performance.now() - start;
			expect(stall).toBeLessThan(MAX_STALL_MS);
			expect(elapsed).toBeLessThan(timeLimitMs + 3000);
			if (result === null) {
				expect(warn).toHaveBeenCalledWith(
					{ note: 'hostile', reason: 'RenderTimeout', job: 'analyze' },
					'note parse cut'
				);
				expect(JSON.stringify(warn.mock.calls)).not.toContain('Hostile');
			} else {
				// A runner fast enough to finish within the limit gets the whole analysis.
				expect(result.headings).toEqual([]);
			}
			// The worker that ran out of time was replaced: the next note parses.
			expect((await analyzeInWorker('# next', 'n.md', { logId: 'n' }))?.title).toBe('next');
		},
		30_000
	);

	it('share the render workers: two in all, with the render memory limit', async () => {
		expect(WORKERS).toBe(2);
		expect(RESOURCE_LIMITS).toEqual({ maxOldGenerationSizeMb: 384, maxYoungGenerationSizeMb: 32 });
		const note = fill('- [[a]] #t\n');
		// Renders and parses at once, more than there are workers.
		const results = await Promise.all([
			renderInWorker(note.slice(0, 20_000), { logId: 'r1' }),
			analyzeInWorker(note.slice(0, 20_000), 'a.md', { logId: 'a1', priority: 'write' }),
			plainTextsInWorker([note.slice(0, 20_000)], {}),
			renderInWorker('**b**', { logId: 'r2' }),
			analyzeInWorker('# b', 'b.md', { logId: 'a2' })
		]);
		expect(results[4]?.title).toBe('b');
		expect(results[3]).toBe('<p><strong>b</strong></p>');
		expect(workerPool().workers).toBeLessThanOrEqual(WORKERS);
	}, 30_000);

	it('give up on a parse that throws, and log it', async () => {
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		// Quotes nested this deep overflow the call stack of the parse.
		const deep = `${'>'.repeat(20_000)} [[Other]] #tag`;
		expect(await analyzeInWorker(deep, 'd.md', { logId: 'deep' })).toBeNull();
		expect(warn).toHaveBeenCalledWith(
			{ note: 'deep', reason: 'RenderFailed', job: 'analyze' },
			'note parse cut'
		);
		// A search excerpt then comes from the markdown after the front matter.
		expect(await plainTextsInWorker([`---\na: 1\n---\n${deep}`], {})).toEqual([deep]);
		expect(cutAnalysis('Work/Deep note.md')).toEqual({
			frontmatter: {},
			tags: [],
			links: [],
			headings: [],
			title: 'Deep note'
		});
	}, 30_000);
});
