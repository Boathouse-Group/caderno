import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyzeNote, type NoteAnalysis } from '#lib/markdown/extract.ts';
import { outlineOf, sectionIn } from '#lib/markdown/sections.ts';
import { logger } from '#lib/server/logger.ts';
import { plainText } from '#lib/markdown/plain.ts';
import {
	analyzeInWorker,
	analyzeParsed,
	cutAnalysis,
	keptNoteMeta,
	metaOf,
	storable
} from './note-parse';
import { RenderBudget, RESOURCE_LIMITS, WORKERS, workerPool } from './note-render';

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
	});

	it('give the plain text from the same parse when asked, as plainText itself', async () => {
		const note = '---\ntags: [a]\n---\n# H\n\n**bold** [[Other|alias]] #b\n';
		const parsed = await analyzeParsed(note, 'x.md', { logId: 'x', plainText: true });
		expect(parsed).toEqual({
			result: { ...analyzeNote(note, 'x.md'), plainText: plainText(note) }
		});
		expect(plainText(note)).toBe('H\nbold alias #b');
		// Without the option the job sends no plain text back.
		const meta = await analyzeParsed(note, 'x.md', { logId: 'x' });
		expect('result' in meta && 'plainText' in meta.result).toBe(false);
	});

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

	it('share the workers of the targets jobs: two in all, with their memory limit', async () => {
		expect(WORKERS).toBe(2);
		expect(RESOURCE_LIMITS).toEqual({ maxOldGenerationSizeMb: 384, maxYoungGenerationSizeMb: 32 });
		const note = fill('- [[a]] #t\n');
		const targets = (content: string) =>
			new RenderBudget().run({ kind: 'targets', notes: [{ path: 't.md', content }] });
		// Targets jobs and parses at once, more than there are workers.
		const results = await Promise.all([
			targets(note.slice(0, 20_000)),
			analyzeInWorker(note.slice(0, 20_000), 'a.md', { logId: 'a1', priority: 'write' }),
			analyzeParsed(note.slice(0, 20_000), 'p.md', { logId: 'p', plainText: true }),
			targets('[[b]]'),
			analyzeInWorker('# b', 'b.md', { logId: 'a2' })
		]);
		expect(results[4]?.title).toBe('b');
		expect(results[3]).toEqual([{ links: ['b'], embeds: [] }]);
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
		expect(cutAnalysis('Work/Deep note.md')).toEqual({
			frontmatter: {},
			tags: [],
			links: [],
			headings: [],
			title: 'Deep note'
		});
	}, 30_000);

	it('stores nothing the database cannot hold from a parse', () => {
		const bad = String.fromCharCode(0);
		const fixed = String.fromCharCode(0xfffd);
		const analysis = {
			...cutAnalysis('a.md'),
			frontmatter: {
				[`k${bad}`]: `v${bad}`,
				list: [`a${bad}`, 1, null, { [`n${bad}`]: true }]
			},
			tags: [`t${bad}`],
			links: [
				{ target: `x${bad}`, alias: null, heading: null },
				{ target: `x${bad}`, alias: null, heading: null }
			]
		} as unknown as NoteAnalysis;
		const meta = metaOf(analysis, 'text');
		expect(meta).toMatchObject({
			frontmatter: {
				[`k${fixed}`]: `v${fixed}`,
				list: [`a${fixed}`, 1, null, { [`n${fixed}`]: true }]
			},
			tags: [`t${fixed}`],
			links: [`x${fixed}`]
		});
		// The page metadata repeats the front matter, so it is made storable the same way.
		expect(meta.pageMeta.properties[0]).toEqual({ key: `k${fixed}`, value: `v${fixed}` });
		expect(JSON.stringify(meta)).not.toContain(bad);
		expect(JSON.stringify(meta)).not.toContain(['\\', 'u', '0', '0', '0', '0'].join(''));
		expect(storable(`p${bad}q${bad}`)).toBe(`p${fixed}q${fixed}`);
		const date = new Date(0);
		expect(storable({ date }).date).toBe(date);
	});

	it('makes a string that is not well formed well formed', () => {
		const lone = String.fromCharCode(0xd800);
		const fixed = String.fromCharCode(0xfffd);
		const meta = metaOf(
			{
				...cutAnalysis('a.md'),
				frontmatter: { [`k${lone}`]: `v${lone}` },
				tags: [`t${lone}`]
			},
			'text'
		);
		expect(meta).toMatchObject({
			frontmatter: { [`k${fixed}`]: `v${fixed}` },
			tags: [`t${fixed}`]
		});
		expect(storable(`a${lone}b`)).toBe(`a${fixed}b`);
		// A pair is a character, not a lone surrogate.
		expect(storable('a\u{1f600}b')).toBe('a\u{1f600}b');
	});
});

describe('keptNoteMeta', () => {
	const OLD = '---\nstatus: velho\n---\n# Antigo\n\ntexto';
	const NOW = '---\ndescription: Agora\nstatus: novo\n---\n# Novo\n\ntexto';

	it('takes the page metadata of the last parse when it comes from the same text', () => {
		const meta = metaOf(analyzeNote(NOW, 'Pasta/Nota.md'), NOW);
		const kept = keptNoteMeta({ ...meta, pageMeta: meta.pageMeta }, NOW);
		expect(kept.pageMeta).toEqual({ ...meta.pageMeta, targets: null });
	});

	it('takes the stored front matter for a newer text, and the last title when it has none', () => {
		const old = metaOf(analyzeNote(OLD, 'Pasta/Nota.md'), OLD);
		const kept = keptNoteMeta(
			{
				frontmatter: { description: 'Agora', status: 'novo' },
				tags: [],
				links: [],
				pageMeta: old.pageMeta
			},
			NOW
		);
		expect(kept.pageMeta).toMatchObject({
			title: 'Antigo',
			description: 'Agora',
			properties: [{ key: 'status', value: 'novo' }],
			targets: null
		});
		const titled = keptNoteMeta(
			{ frontmatter: { title: 'Dado' }, tags: [], links: [], pageMeta: null },
			NOW
		);
		expect(titled.pageMeta.title).toBe('Dado');
		expect(
			keptNoteMeta({ frontmatter: {}, tags: [], links: [], pageMeta: null }, NOW).pageMeta.title
		).toBeNull();
	});
});
