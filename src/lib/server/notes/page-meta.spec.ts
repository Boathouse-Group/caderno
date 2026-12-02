import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { analyzeNote } from '#lib/markdown/extract.ts';
import { PAGE_META_VERSION, type PageMeta } from '#lib/markdown/page-meta.ts';
import { noteTargetParts } from '#lib/markdown/render.ts';
import { db } from '#lib/server/db/index.ts';
import { note, operationRun } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import type { RenderJob } from '#lib/server/render/jobs.ts';
import * as noteParse from '#lib/server/render/note-parse.ts';
import { workerPool } from '#lib/server/render/note-render.ts';
import { RenderTimeout } from '#lib/server/render/pool.ts';
import { serializeError } from '#lib/server/log-errors.ts';
import {
	fillStoredValues,
	PAGE_META_RUN,
	parseStored,
	PLAIN_TEXT_RUN,
	REPARSE_BACKOFF_MS,
	reparsePendingNotes,
	resetFill
} from './reparse';
import { restoreFromTrash } from './history';
import { siteScope, type Scope } from './scope';
import * as notes from './service';

let userId: string;
let site: Scope;

/** The lines a spied logger method got, as the logger writes them. */
function written(spy: { mock: { calls: unknown[][] } }): string {
	return JSON.stringify(
		spy.mock.calls.map(([fields, message]) => {
			const { err, ...rest } = fields as { err?: unknown };
			return [{ ...rest, err: serializeError(err) }, message];
		})
	);
}

/** The stored metadata of one of the test person's notes. */
async function rowOf(path: string) {
	const [row] = await db
		.select()
		.from(note)
		.where(and(eq(note.ownerId, userId), eq(note.path, path), isNull(note.deletedAt)));
	return row;
}

/** The metadata a fresh parse of the text gives, as a write stores it. */
function freshMeta(path: string, content: string) {
	const analysis = analyzeNote(content, path);
	return noteParse.metaOf(
		{ ...analysis, targets: noteTargetParts(content, analysis.title) },
		content
	);
}

/** The kinds of the jobs the pool was given, with an analyze job's `targets` flag. */
function jobsOf(run: { mock: { calls: unknown[][] } }): string[] {
	return run.mock.calls.map(([job]) => {
		const j = job as RenderJob;
		return j.kind === 'analyze' && j.targets ? 'analyze+targets' : j.kind;
	});
}

const CORPUS: Record<string, string> = {
	'Plain.md': 'Just words.',
	'Front.md':
		'---\ntitle: Plano\ndescription: "  Um   plano\n  longo "\nstatus: aberto\ntags: [casa, obra]\nmeta:\n  zeta: 1\n  alfa: [2, 3]\nn: 1e3\nok: true\nnone:\n---\n# Plano\n\nTexto #extra com [[Menu]] e [[Menu|outro]].',
	'Work/Links.md':
		'# Heading [[In heading]]\n\n[a](Same.md) [b](../Up.md#Part) [c](#Local) [d](https://example.com)\n\n![[Embedded]] ![[Embedded#Part]] ![[photo.png]] `[[Code]]` %%[[Hidden]]%%',
	'Work/Deep/Syntax.md':
		'> [!note] Callout [[In callout]]\n> ![[Boxed]]\n\n- [ ] [[Task]]\n\n| a | b |\n| - | - |\n| [[Cell\\|alias]] | [t](Table.md) |\n\n$[[Math]]$ ==[[Mark]]== ^[[[Inline note]]]',
	'Untitled.md': '## Not a title\n\n[[Somewhere]]'
};

beforeEach(async () => {
	userId = await createUser();
	site = siteScope(userId);
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('the metadata a write stores for the note page (decision 0146)', () => {
	it('comes from the parse of the write, in one job, and matches a fresh parse', async () => {
		const run = vi.spyOn(workerPool(), 'run');
		for (const [path, content] of Object.entries(CORPUS)) {
			await notes.writeNote(site, path, content);
		}
		expect(jobsOf(run)).toEqual(Object.keys(CORPUS).map(() => 'analyze+targets'));
		for (const [path, content] of Object.entries(CORPUS)) {
			const row = await rowOf(path);
			const fresh = freshMeta(path, content);
			expect(row.metaPending).toBe(false);
			expect(row.frontmatter).toEqual(fresh.frontmatter);
			expect(row.tags).toEqual(fresh.tags);
			expect(row.links).toEqual(fresh.links);
			// The properties keep the order of the front matter, which `jsonb` does not keep.
			expect(row.pageMeta).toStrictEqual(fresh.pageMeta);
		}
		const front = (await rowOf('Front.md')).pageMeta as PageMeta;
		expect(front.title).toBe('Plano');
		expect(front.description).toBe('Um plano longo');
		expect(front.properties).toEqual([
			{ key: 'status', value: 'aberto' },
			{ key: 'meta', value: '{"zeta":1,"alfa":[2,3]}' },
			{ key: 'n', value: '1000' },
			{ key: 'ok', value: 'true' },
			{ key: 'none', value: '' }
		]);
		// No title in the text: the page shows the file name, which a move changes.
		expect((await rowOf('Untitled.md')).pageMeta?.title).toBeNull();
		// An embed is a link too, for when it opens no note. The leading heading that holds the
		// title is apart: the page leaves it out and an embed of the note shows it.
		expect((await rowOf('Work/Links.md')).pageMeta?.targets).toEqual({
			wikilinks: ['Embedded', 'photo.png'],
			embeds: ['Embedded'],
			paths: ['Same.md', '../Up.md'],
			lead: { heading: 'Heading [[In heading]]', wikilinks: ['In heading'], embeds: [], paths: [] }
		});
	});

	it('leaves the targets out of the parse after a cut one, so a slow note still gets the rest', async () => {
		await notes.writeNote(site, 'Slow.md', '---\ntags: [a]\n---\n# Slow\n\n[[Other]]');
		await db
			.update(note)
			.set({ metaPending: true, metaAttempts: 1, pageMeta: null })
			.where(and(eq(note.ownerId, userId), eq(note.path, 'Slow.md')));
		const run = vi.spyOn(workerPool(), 'run');
		const row = await rowOf('Slow.md');
		await parseStored(row, { logId: row.id, owner: userId, targets: true });
		expect(jobsOf(run)).toEqual(['analyze']);
		const after = await rowOf('Slow.md');
		expect(after.metaPending).toBe(false);
		expect(after.tags).toEqual(['a']);
		expect(after.pageMeta).toMatchObject({ title: 'Slow', targets: null });
	});

	it('is filled for notes stored before it by the background job, which never marks them pending', async () => {
		await notes.writeNote(site, 'A.md', '---\ntags: [a]\n---\n# A\n\n[x](B.md)');
		await notes.writeNote(site, 'B.md', 'b #b [[A]]');
		await notes.writeNote(site, 'Gone.md', 'gone');
		await notes.deleteNote(site, 'Gone.md');
		await startFill();
		const versions = [(await rowOf('A.md')).version, (await rowOf('B.md')).version];

		const run = vi.spyOn(workerPool(), 'run');
		const update = vi.spyOn(db, 'update');
		// The pass reaches the end of the table with none left, and records it.
		expect(await fillStoredValues({ budgetMs: 60_000 })).toEqual({
			filled: 2,
			cut: 0,
			done: true
		});
		expect(jobsOf(run)).toEqual(['analyze+targets', 'analyze+targets']);
		// One store per note, and no mark.
		expect(update).toHaveBeenCalledTimes(2);
		for (const [i, path] of ['A.md', 'B.md'].entries()) {
			const row = await rowOf(path);
			const fresh = freshMeta(path, row.content);
			expect(row).toMatchObject({ metaPending: false, metaAttempts: 0, version: versions[i] });
			expect(row.pageMeta).toStrictEqual(fresh.pageMeta);
		}
		// A note in the recycle bin is left for the fill after its restore.
		const [gone] = await db
			.select({ pageMeta: note.pageMeta })
			.from(note)
			.where(and(eq(note.ownerId, userId), eq(note.path, 'Gone.md')));
		expect(gone.pageMeta).toBeNull();

		// No pass looks again, in this process or a new one.
		expect(await doneRuns()).toHaveLength(1);
		await db.update(note).set({ pageMeta: null }).where(eq(note.ownerId, userId));
		expect(await fillStoredValues()).toEqual({ filled: 0, cut: 0, done: true });
		resetFill();
		expect(await fillStoredValues()).toEqual({ filled: 0, cut: 0, done: true });
		expect((await rowOf('A.md')).pageMeta).toBeNull();
	}, 30_000);

	it('counts a cut fill parse as a try, leaves the targets out after it, and stores nothing over a newer text', async () => {
		await notes.writeNote(site, 'Slow.md', '# Slow');
		await notes.writeNote(site, 'Race.md', '# Race');
		await startFill();
		const pool = workerPool();
		const real = pool.run.bind(pool);
		vi.spyOn(pool, 'run').mockImplementation(async (...args: Parameters<typeof real>) => {
			const [job] = args;
			if (job.kind === 'analyze' && job.path === 'Slow.md') throw new RenderTimeout('slow');
			// A write lands while the fill parses the note.
			if (job.kind === 'analyze' && job.path === 'Race.md') {
				await db
					.update(note)
					.set({ content: '# Newer', version: sql`${note.version} + 1` })
					.where(and(eq(note.ownerId, userId), eq(note.path, 'Race.md')));
			}
			return real(...args);
		});
		vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		expect(await fillStoredValues({ budgetMs: 60_000 })).toEqual({
			filled: 0,
			cut: 1,
			done: false
		});
		// The cut note is not marked pending: it counts a try and waits out a back-off.
		const slow = await rowOf('Slow.md');
		expect(slow).toMatchObject({ metaPending: false, metaAttempts: 1, pageMeta: null });
		expect(slow.metaRetryAt).not.toBeNull();
		expect((await rowOf('Race.md')).pageMeta).toBeNull();
		// The next pass parses the other note, and leaves the end unrecorded while one waits.
		vi.restoreAllMocks();
		const run = vi.spyOn(workerPool(), 'run');
		expect(await fillStoredValues({ budgetMs: 60_000 })).toEqual({
			filled: 1,
			cut: 0,
			done: false
		});
		expect(jobsOf(run)).toEqual(['analyze+targets']);
		expect((await rowOf('Race.md')).pageMeta).toMatchObject({ title: 'Newer' });
		expect(await doneRuns()).toEqual([]);
		// After its back-off, the cut note is parsed without the targets, and the fill ends.
		run.mockClear();
		const due = new Date(Date.now() + REPARSE_BACKOFF_MS + 1000);
		expect(await fillStoredValues({ budgetMs: 60_000, now: due })).toEqual({
			filled: 1,
			cut: 0,
			done: true
		});
		expect(jobsOf(run)).toEqual(['analyze']);
		expect(await rowOf('Slow.md')).toMatchObject({ metaAttempts: 0, metaRetryAt: null });
		expect((await rowOf('Slow.md')).pageMeta).toMatchObject({ title: 'Slow', targets: null });
		expect(await doneRuns()).toHaveLength(1);
	}, 30_000);
});

describe('the notes a background pass cannot store', () => {
	/** A parse whose metadata PostgreSQL rejects for the note whose text holds `marker`. */
	function failStoreOf(marker: string) {
		const real = noteParse.metaOf;
		vi.spyOn(noteParse, 'metaOf').mockImplementation((analysis, content) => {
			const meta = real(analysis, content);
			if (!content.includes(marker)) return meta;
			const bad = String.fromCharCode(0);
			return { ...meta, frontmatter: { x: bad }, pageMeta: { ...meta.pageMeta, title: bad } };
		});
		return vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
	}

	it('stores nothing the database cannot hold in page metadata', async () => {
		// A YAML escape and a percent escape give the character in each place the metadata keeps it.
		const yaml = ['\\', '0'].join('');
		const percent = ['%', '00'].join('');
		const text = `---\ntitle: "T${yaml}"\ntags: ["a${yaml}b"]\n"k${yaml}": "v${yaml}"\n---\n# T\n\n[x](a${percent}b.md) [[c]]`;
		await notes.writeNote(site, 'Unstorable.md', text);
		const row = await rowOf('Unstorable.md');
		expect(row.metaPending).toBe(false);
		expect(JSON.stringify([row.frontmatter, row.tags, row.links, row.pageMeta])).not.toContain(
			['\\u00', '00'].join('')
		);
		expect(row.frontmatter).toEqual({ title: 'T�', tags: ['a�b'], 'k�': 'v�' });
		expect(row.tags).toEqual(['a�b']);
		expect(row.pageMeta?.targets?.paths).toEqual(['a�b.md']);
		expect(row.pageMeta?.properties).toEqual([{ key: 'k�', value: 'v�' }]);
	});

	it('goes on with the pass when one note cannot be stored', async () => {
		await markFilled();
		await notes.writeNote(site, 'Bad.md', 'secret words');
		await notes.writeNote(site, 'Good.md', '#good');
		await db.update(note).set({ metaPending: false }).where(eq(note.metaPending, true));
		await db
			.update(note)
			.set({ metaPending: true })
			.where(and(eq(note.ownerId, userId), inArray(note.path, ['Bad.md', 'Good.md'])));
		const warn = failStoreOf('secret');
		expect(await reparsePendingNotes(new Date(), { budgetMs: 60_000 })).toEqual({
			parsed: 1,
			cut: 1
		});
		expect(await rowOf('Good.md')).toMatchObject({ metaPending: false, tags: ['good'] });
		// The note counts a try, so the job gives it up after a few passes, and the log has no text.
		expect(await rowOf('Bad.md')).toMatchObject({ metaPending: true, metaAttempts: 1 });
		const [fields, line] = warn.mock.calls[0] as [{ note: string; err: unknown }, string];
		expect(fields.note).toBe((await rowOf('Bad.md')).id);
		expect(Object.keys(fields)).toEqual(['note', 'err']);
		expect(line).toBe('note metadata could not be stored');
		expect(written(warn)).not.toContain('secret');
	}, 30_000);

	it('goes on with the fill when one note cannot be stored', async () => {
		await notes.writeNote(site, 'Bad.md', 'secret words');
		await notes.writeNote(site, 'Good.md', '#good');
		await startFill();
		const warn = failStoreOf('secret');
		expect(await fillStoredValues({ budgetMs: 60_000 })).toEqual({
			filled: 1,
			cut: 1,
			done: false
		});
		expect((await rowOf('Good.md')).pageMeta).not.toBeNull();
		// The note counts a try and waits out a back-off, and the log has no text.
		expect(await rowOf('Bad.md')).toMatchObject({
			metaPending: false,
			metaAttempts: 1,
			pageMeta: null
		});
		expect(warn.mock.calls.map(([, line]) => line)).toEqual([
			'note plain text or page metadata could not be stored',
			'note plain text or page metadata not filled'
		]);
		expect(written(warn)).not.toContain('secret');
		expect(await doneRuns()).toEqual([]);
	}, 30_000);
});

describe('the fill of page metadata', () => {
	it('reads the notes in batches by id, not with a query for each turn', async () => {
		for (const name of ['A', 'B', 'C', 'D', 'E']) await notes.writeNote(site, `${name}.md`, '#t');
		await startFill();
		const run = vi.spyOn(workerPool(), 'run');
		const execute = vi.spyOn(db, 'execute');
		expect(await fillStoredValues({ budgetMs: 60_000, batch: 2 })).toEqual({
			filled: 5,
			cut: 0,
			done: true
		});
		expect(jobsOf(run)).toEqual(Array(5).fill('analyze+targets'));
		// Batches of 2, 2 and 1, one that finds the end, and the check that no note is left.
		expect(execute).toHaveBeenCalledTimes(5);
		expect(await withoutPageMetaCount()).toBe(0);
		expect(await doneRuns()).toHaveLength(1);
	}, 30_000);

	it('serves one note per owner per turn, the owners in turns', async () => {
		const owners = [userId, await createUser(), await createUser()];
		for (const [i, id] of owners.entries()) {
			for (const name of ['One', 'Two']) {
				await notes.writeNote(siteScope(id), `${name}.md`, `#owner${i}${name}`);
			}
		}
		await startFill(owners);
		const order: string[] = [];
		const pool = workerPool();
		const real = pool.run.bind(pool);
		vi.spyOn(pool, 'run').mockImplementation((...args: Parameters<typeof real>) => {
			if (args[0].kind === 'analyze') order.push(args[0].content.slice(0, 7));
			return real(...args);
		});
		expect(await fillStoredValues({ budgetMs: 60_000, ownersPerTurn: 2 })).toEqual({
			filled: 6,
			cut: 0,
			done: true
		});
		// Every owner has a note parsed before any has two.
		expect(new Set(order.slice(0, 3)).size).toBe(3);
	}, 30_000);

	it('starts no parse past its budget and goes on with the notes it left', async () => {
		for (const name of ['One', 'Two', 'Three']) await notes.writeNote(site, `${name}.md`, '#t');
		await startFill();
		const pool = workerPool();
		const real = pool.run.bind(pool);
		// The budget of a pass runs out after its first parse: the clock jumps when it ends.
		let late = false;
		const clock = performance.now.bind(performance);
		vi.spyOn(performance, 'now').mockImplementation(() => clock() + (late ? 1e6 : 0));
		vi.spyOn(pool, 'run').mockImplementation(async (...args: Parameters<typeof real>) => {
			const ran = await real(...args);
			late = true;
			return ran;
		});
		const pass = { filled: 1, cut: 0, done: false };
		expect(await fillStoredValues()).toEqual(pass);
		expect(await doneRuns()).toEqual([]);
		late = false;
		expect(await fillStoredValues()).toEqual(pass);
		late = false;
		expect(await fillStoredValues()).toEqual(pass);
		expect(await withoutPageMetaCount()).toBe(0);
		// The pass that finds the end records it.
		late = false;
		expect(await fillStoredValues()).toEqual({ filled: 0, cut: 0, done: true });
		expect(await doneRuns()).toHaveLength(1);
	}, 30_000);
});

describe('a note restored from the recycle bin', () => {
	it('is marked pending when it has no page metadata, for the job to parse', async () => {
		await markFilled();
		await notes.writeNote(site, 'Earlier.md', '#earlier');
		await notes.writeNote(site, 'Stored.md', '#stored');
		const ids: Record<string, string> = {};
		for (const path of ['Earlier.md', 'Stored.md']) {
			ids[path] = (await rowOf(path)).id;
			await notes.deleteNote(site, path);
		}
		await db.update(note).set({ pageMeta: null }).where(eq(note.id, ids['Earlier.md']));
		// The job reads every person's notes: earlier tests leave some pending.
		await db.update(note).set({ metaPending: false }).where(eq(note.metaPending, true));
		for (const id of Object.values(ids)) await restoreFromTrash(userId, id);
		// It keeps the metadata it had; only a note without page metadata waits for a parse.
		expect(await rowOf('Earlier.md')).toMatchObject({ metaPending: true, tags: ['earlier'] });
		expect(await rowOf('Stored.md')).toMatchObject({ metaPending: false });
		expect(await reparsePendingNotes(new Date(), { budgetMs: 60_000 })).toEqual({
			parsed: 1,
			cut: 0
		});
		expect(await rowOf('Earlier.md')).toMatchObject({ metaPending: false });
		expect((await rowOf('Earlier.md')).pageMeta).toStrictEqual(
			freshMeta('Earlier.md', '#earlier').pageMeta
		);
	}, 30_000);
});

describe('the reads that check the stored page metadata', () => {
	it('hash the text only when asked for it', async () => {
		await notes.writeNote(site, 'Read.md', '# Read');
		const hash = vi.spyOn(noteParse, 'textHash');
		expect((await notes.readNote(site, 'Read.md')).stored).toBeNull();
		expect(hash).not.toHaveBeenCalled();
		const read = await notes.readNote(site, 'Read.md', { pageMeta: true });
		expect(read.stored?.pageMeta.title).toBe('Read');
		expect(hash).toHaveBeenCalledTimes(1);
	});

	it('count a value of another version as missing, and the fill stores it again', async () => {
		await notes.writeNote(site, 'Old.md', '---\ntitle: Old\n---\n[[Menu]]');
		await startFill();
		const fresh = freshMeta('Old.md', (await rowOf('Old.md')).content).pageMeta;
		const older = { ...fresh, version: PAGE_META_VERSION - 1 };
		await db.update(note).set({ pageMeta: older }).where(eq(note.ownerId, userId));
		// The page parses the note as if it had no page metadata.
		const read = await notes.readNote(site, 'Old.md', { pageMeta: true });
		expect(read.stored).toBeNull();
		expect(await fillStoredValues({ budgetMs: 60_000 })).toEqual({
			filled: 1,
			cut: 0,
			done: true
		});
		expect((await rowOf('Old.md')).pageMeta).toStrictEqual(fresh);
		expect((await notes.readNote(site, 'Old.md', { pageMeta: true })).stored?.pageMeta).toEqual(
			fresh
		);
	}, 30_000);
});

/**
 * Starts the fill of page metadata again with the test person's notes alone without it: the fill
 * reads every person's notes, and earlier tests leave some without it, or pending. The fill of
 * the plain text is over (`service.spec.ts` tests it).
 */
async function startFill(owners: string[] = [userId]) {
	await db.delete(operationRun).where(inArray(operationRun.kind, [PAGE_META_RUN, PLAIN_TEXT_RUN]));
	await db.insert(operationRun).values({ kind: PLAIN_TEXT_RUN });
	resetFill();
	const stub: PageMeta = {
		version: PAGE_META_VERSION,
		title: null,
		description: null,
		properties: [],
		targets: null,
		text: ''
	};
	await db.update(note).set({ pageMeta: stub }).where(isNull(note.pageMeta));
	await db.update(note).set({ metaPending: false }).where(eq(note.metaPending, true));
	await db.update(note).set({ pageMeta: null }).where(inArray(note.ownerId, owners));
}

/** The fill has ended: no pass reads the notes without page metadata or plain text. */
async function markFilled() {
	await db.delete(operationRun).where(inArray(operationRun.kind, [PAGE_META_RUN, PLAIN_TEXT_RUN]));
	await db.insert(operationRun).values([{ kind: PAGE_META_RUN }, { kind: PLAIN_TEXT_RUN }]);
	resetFill();
}

/** The records that the fill has ended. */
function doneRuns() {
	return db.select().from(operationRun).where(eq(operationRun.kind, PAGE_META_RUN));
}

/** The live notes of the test person that have no page metadata. */
async function withoutPageMetaCount(): Promise<number> {
	const rows = await db
		.select({ id: note.id })
		.from(note)
		.where(and(eq(note.ownerId, userId), isNull(note.deletedAt), isNull(note.pageMeta)));
	return rows.length;
}
