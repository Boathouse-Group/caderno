import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { holdProcessLock, releaseProcessLock } from '#lib/server/instance/processes.ts';
import { MAX_NOTE_BYTES, MAX_NOTE_KB } from '#lib/notes/limits.ts';
import { analyzeNote } from '#lib/markdown/extract.ts';
import { plainText } from '#lib/markdown/plain.ts';
import { db } from '#lib/server/db/index.ts';
import { note, operationRun } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { parseLimits } from '#lib/server/render/note-parse.ts';
import { workerPool } from '#lib/server/render/note-render.ts';
import { RenderBusy, RenderClosed, RenderTimeout } from '#lib/server/render/pool.ts';
import { parseRestored, restoreVersion } from './history';
import {
	countCutParse,
	fillStoredValues,
	PAGE_META_RUN,
	PLAIN_TEXT_RUN,
	REPARSE_BACKOFF_MS,
	REPARSE_MAX_ATTEMPTS,
	REPARSE_MAX_BACKOFF_MS,
	reparseBackoffMs,
	reparsePendingNotes,
	resetFill,
	withReparseLock
} from './reparse';
import { NoteError, siteScope, type Scope } from './scope';
import * as notes from './service';
import { TURN_WAIT_MS } from './turns';
import { serializeError } from '#lib/server/log-errors.ts';

/** A failed store as Drizzle reports it: the note's text is in the parameters. */
function failedStore() {
	return Object.assign(new Error('Failed query: update "note" set "x" = $1\nparams: SECRET TEXT'), {
		code: '22P05',
		params: ['SECRET TEXT']
	});
}

/** The lines a spied logger method got, as the logger writes them. */
function written(spy: { mock: { calls: unknown[][] } }): string {
	return JSON.stringify(
		spy.mock.calls.map(([fields, message]) => {
			const { err, ...rest } = fields as { err?: unknown };
			return [{ ...rest, err: serializeError(err) }, message];
		})
	);
}

let userId: string;
let site: Scope;

/** What `editNote` finds a section among, parsed here on the test's thread. */
function headingsOf(content: string) {
	return analyzeNote(content).headings;
}

function agent(overrides: Partial<Scope> = {}): Scope {
	return {
		userId,
		connectionId: null,
		canWrite: true,
		folderPaths: null,
		agent: true,
		...overrides
	};
}

async function expectNoteError(promise: Promise<unknown>, code: NoteError['code']): Promise<void> {
	await expect(promise).rejects.toSatisfy((err) => err instanceof NoteError && err.code === code);
}

/** Whether the stored metadata of the test person's note is pending (decision 0138). */
async function pendingOf(path: string): Promise<boolean | undefined> {
	const [row] = await db
		.select({ pending: note.metaPending })
		.from(note)
		.where(and(eq(note.ownerId, userId), eq(note.path, path), isNull(note.deletedAt)));
	return row?.pending;
}

/** The pool's parses answer with `text` as the note's plain text. */
function parsesWithPlainText(text: string) {
	const pool = workerPool();
	const real = pool.run.bind(pool);
	return vi.spyOn(pool, 'run').mockImplementation(async (...args: Parameters<typeof real>) => {
		const ran = (await real(...args)) as { result: object; ms: number };
		return { ...ran, result: { ...ran.result, plainText: text } } as never;
	});
}

beforeEach(async () => {
	userId = await createUser();
	site = siteScope(userId);
});

describe('write and read', () => {
	it('creates a note, its folders and a first version, then reads it back', async () => {
		const created = await notes.writeNote(
			agent(),
			'Projects/Work/Plan',
			'# Plan\n\nHello #idea [[Other]]\n'
		);
		expect(created).toEqual({ path: 'Projects/Work/Plan.md', version: 1, created: true });

		const read = await notes.readNote(site, 'Projects/Work/Plan.md');
		expect(read.content).toContain('Hello');
		expect(read.version).toBe(1);

		const folders = await notes.listFolders(site);
		expect(folders.map((f) => f.path)).toEqual(['Projects', 'Projects/Work']);
		expect(folders.find((f) => f.path === 'Projects/Work')?.notes).toBe(1);

		const meta = await notes.getNoteMetadata(site, 'Projects/Work/Plan.md');
		expect(meta.tags).toEqual(['idea']);
		expect(meta.links).toEqual(['Other']);
	});

	it('rejects a stale expected version and accepts the current one', async () => {
		await notes.writeNote(site, 'a.md', 'one');
		await notes.writeNote(site, 'a.md', 'two');
		await expectNoteError(
			notes.writeNote(site, 'a.md', 'three', { expectedVersion: 1 }),
			'conflict'
		);
		const ok = await notes.writeNote(site, 'a.md', 'three', { expectedVersion: 2 });
		expect(ok.version).toBe(3);
	});

	it('expected version 0 means the note must not exist yet', async () => {
		await notes.writeNote(site, 'new.md', 'x', { expectedVersion: 0 });
		await expectNoteError(notes.writeNote(site, 'new.md', 'y', { expectedVersion: 0 }), 'conflict');
	});

	it('rejects paths that escape the notebook', async () => {
		await expectNoteError(notes.writeNote(site, '../secret.md', 'x'), 'invalid_path');
		await expectNoteError(notes.writeNote(site, 'a//b.md', 'x'), 'invalid_path');
	});

	it('rejects names that would break wikilink syntax', async () => {
		for (const bad of ['x]] [[y.md', 'a|b.md', 'a#b.md', 'a^b.md']) {
			await expectNoteError(notes.writeNote(site, bad, 'x'), 'invalid_path');
		}
	});

	it('prepends after front matter that has no trailing newline', () => {
		expect(notes.applyEdit('---\ntitle: x\n---', { operation: 'prepend', content: 'top' })).toBe(
			'---\ntitle: x\n---\ntop\n'
		);
	});

	it('reads the outline and a single section', async () => {
		const content =
			'# T\n\nintro\n\n## Decisions\n\n- one\n\n### Detail\n\nd\n\n## Next\n\nlater\n';
		await notes.writeNote(site, 'doc.md', content);
		const outline = await notes.readNote(site, 'doc.md', { outline: true });
		expect(outline.outline?.map((h) => h.text)).toEqual(['T', 'Decisions', 'Detail', 'Next']);
		const section = await notes.readNote(site, 'doc.md', { section: 'decisions' });
		expect(section.content).toBe('## Decisions\n\n- one\n\n### Detail\n\nd\n');
		await expectNoteError(
			notes.readNote(site, 'doc.md', { section: 'Missing' }),
			'invalid_request'
		);
	});
});

describe('edit_note', () => {
	const base = '---\ntitle: X\n---\n# X\n\n## A\n\nalpha\n\n## B\n\nbeta\n';

	it('appends, prepends after front matter, and replaces exact text', () => {
		expect(notes.applyEdit(base, { operation: 'append', content: 'end' })).toBe(`${base}end`);
		expect(notes.applyEdit(base, { operation: 'prepend', content: 'top' })).toBe(
			'---\ntitle: X\n---\ntop\n# X\n\n## A\n\nalpha\n\n## B\n\nbeta\n'
		);
		expect(
			notes.applyEdit(base, { operation: 'replace', oldText: 'beta', content: 'gamma' })
		).toContain('gamma');
		expect(() =>
			notes.applyEdit('a a', { operation: 'replace', oldText: 'a', content: 'b' })
		).toThrow(/2 times/);
		expect(() =>
			notes.applyEdit('a', { operation: 'replace', oldText: 'z', content: 'b' })
		).toThrow(/not found/);
	});

	it('works inside a section', () => {
		const headings = headingsOf(base);
		const appended = notes.applyEdit(
			base,
			{ operation: 'append', section: 'A', content: 'more' },
			headings
		);
		expect(appended).toBe('---\ntitle: X\n---\n# X\n\n## A\n\nalpha\nmore\n\n## B\n\nbeta\n');
		const replaced = notes.applyEdit(
			base,
			{ operation: 'replace', section: 'B', content: 'new body' },
			headings
		);
		expect(replaced).toBe('---\ntitle: X\n---\n# X\n\n## A\n\nalpha\n\n## B\nnew body\n');
		const prepended = notes.applyEdit(
			base,
			{ operation: 'prepend', section: 'B', content: 'first' },
			headings
		);
		expect(prepended).toContain('## B\nfirst\n\nbeta');
		// Trailing newlines of a long run go in linear time.
		const lines = `${'\n'.repeat(250_000)}x\n\n`;
		const start = performance.now();
		const long = notes.applyEdit(base, { operation: 'prepend', content: lines });
		expect(performance.now() - start).toBeLessThan(500);
		expect(long).toBe(
			`---\ntitle: X\n---\n${'\n'.repeat(250_000)}x\n# X\n\n## A\n\nalpha\n\n## B\n\nbeta\n`
		);
	});

	it('stores every edit as a new version and enforces expected_version', async () => {
		await notes.writeNote(site, 'e.md', base);
		const r = await notes.editNote(agent(), 'e.md', {
			operation: 'append',
			content: 'x',
			expectedVersion: 1
		});
		expect(r.version).toBe(2);
		await expectNoteError(
			notes.editNote(agent(), 'e.md', { operation: 'append', content: 'y', expectedVersion: 1 }),
			'conflict'
		);
	});
});

describe('the parse of a section edit, inside its turn', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	/** The version of the note moves on while its headings are parsed, as another process would. */
	function changeWhileParsing(onParse: () => void = () => undefined) {
		const pool = workerPool();
		const real = pool.run.bind(pool);
		const waits: (number | undefined)[] = [];
		let changed = false;
		const run = vi
			.spyOn(pool, 'run')
			.mockImplementation(async (...args: Parameters<typeof real>) => {
				const [job, , options] = args;
				if (job.kind === 'analyze') waits.push(options?.maxWaitMs);
				if (!changed) {
					changed = true;
					await db
						.update(note)
						.set({ version: sql`${note.version} + 1` })
						.where(and(eq(note.ownerId, userId), eq(note.path, 'Sec.md')));
					onParse();
				}
				return real(...args);
			});
		return { waits, run };
	}

	it('waits for a worker as long as a write for the first parse, and as long as a page view for a retry', async () => {
		await notes.writeNote(site, 'Sec.md', '# A\n\ntext\n');
		const { waits } = changeWhileParsing();
		await notes.editNote(site, 'Sec.md', { operation: 'append', section: 'A', content: 'x' });
		expect(waits.slice(0, 2)).toEqual([parseLimits.maxWaitMs.write, parseLimits.maxWaitMs.read]);
	});

	it('starts no retry when the turn has used the time of one more parse', async () => {
		await notes.writeNote(site, 'Sec.md', '# A\n\ntext\n');
		// The clock jumps by the turn's wait once the first parse is done.
		let late = false;
		const clock = performance.now.bind(performance);
		vi.spyOn(performance, 'now').mockImplementation(() => clock() + (late ? TURN_WAIT_MS : 0));
		const { waits } = changeWhileParsing(() => (late = true));
		await expectNoteError(
			notes.editNote(site, 'Sec.md', { operation: 'append', section: 'A', content: 'x' }),
			'conflict'
		);
		expect(waits).toHaveLength(1);
	});
});

describe('repeated headings', () => {
	const log = '# Log\n## 2026-11-28\n### Detalhe\ntext A\n## 2026-11-29\n### Detalhe\ntext B\n';
	const several = [
		'Several sections match "Detalhe". Pass one of these values as section:',
		'- "2026-11-28 > Detalhe" (line 3)',
		'- "2026-11-29 > Detalhe" (line 6)'
	].join('\n');

	async function errorMessage(promise: Promise<unknown>): Promise<string> {
		const err = await promise.then(
			() => null,
			(e: unknown) => e
		);
		if (!(err instanceof NoteError) || err.code !== 'invalid_request') throw err;
		return err.message;
	}

	beforeEach(async () => {
		await notes.writeNote(site, 'log.md', log);
	});

	it('reads one of them by its path, and the error lists the paths', async () => {
		expect(await errorMessage(notes.readNote(agent(), 'log.md', { section: 'Detalhe' }))).toBe(
			several
		);
		const r = await notes.readNote(agent(), 'log.md', { section: '2026-11-29 > Detalhe' });
		expect(r.content).toBe('### Detalhe\ntext B\n');
		expect(r.section).toBe('Detalhe');
	});

	it('gives the section value of each heading in the outline', async () => {
		const r = await notes.readNote(agent(), 'log.md', { outline: true });
		expect(r.outline?.map((h) => [h.line, h.section])).toEqual([
			[1, 'Log'],
			[2, '2026-11-28'],
			[3, '2026-11-28 > Detalhe'],
			[5, '2026-11-29'],
			[6, '2026-11-29 > Detalhe']
		]);
	});

	it('refuses every edit operation on the repeated text, and applies it on the path', () => {
		const cases: [notes.EditInput, string][] = [
			[
				{ operation: 'append', content: 'more' },
				'# Log\n## 2026-11-28\n### Detalhe\ntext A\n## 2026-11-29\n### Detalhe\ntext B\nmore\n'
			],
			[
				{ operation: 'prepend', content: 'first' },
				'# Log\n## 2026-11-28\n### Detalhe\ntext A\n## 2026-11-29\n### Detalhe\nfirst\ntext B\n'
			],
			[
				{ operation: 'replace', content: 'new body' },
				'# Log\n## 2026-11-28\n### Detalhe\ntext A\n## 2026-11-29\n### Detalhe\nnew body\n'
			],
			[
				{ operation: 'replace', oldText: 'text', content: 'note' },
				'# Log\n## 2026-11-28\n### Detalhe\ntext A\n## 2026-11-29\n### Detalhe\nnote B\n'
			]
		];
		const headings = headingsOf(log);
		for (const [input, expected] of cases) {
			const what = `${input.operation}${input.oldText ? ' with old_text' : ''}`;
			expect(() => notes.applyEdit(log, { ...input, section: 'Detalhe' }, headings), what).toThrow(
				several
			);
			expect(
				notes.applyEdit(log, { ...input, section: '2026-11-29 > Detalhe' }, headings),
				what
			).toBe(expected);
		}
		expect(
			notes.applyEdit(
				log,
				{
					operation: 'replace',
					oldText: 'text',
					content: 'note',
					section: '2026-11-28 > Detalhe'
				},
				headings
			)
		).toBe('# Log\n## 2026-11-28\n### Detalhe\nnote A\n## 2026-11-29\n### Detalhe\ntext B\n');
	});

	it('edits through the service by the path and refuses the repeated text', async () => {
		expect(
			await errorMessage(
				notes.editNote(agent(), 'log.md', { operation: 'append', content: 'x', section: 'Detalhe' })
			)
		).toBe(several);
		const r = await notes.editNote(agent(), 'log.md', {
			operation: 'append',
			content: 'more',
			section: '2026-11-28 > Detalhe',
			expectedVersion: 1
		});
		expect(r.version).toBe(2);
		expect((await notes.readNote(agent(), 'log.md')).content).toBe(
			'# Log\n## 2026-11-28\n### Detalhe\ntext A\nmore\n\n## 2026-11-29\n### Detalhe\ntext B\n'
		);
	});

	it('matches a path through skipped levels, and the whole text of one heading first', async () => {
		await notes.writeNote(
			site,
			'deep.md',
			'# Log\n## Day 1\n### Detalhe\n#### Nota\na\n## Day 2\n### Detalhe\n#### Nota\nb\n'
		);
		const deep = await notes.readNote(agent(), 'deep.md', { section: 'day 2 > nota' });
		expect(deep.content).toBe('#### Nota\nb\n');

		await notes.writeNote(site, 'arrow.md', '# A > B\nx\n# A\n## B\ny\n');
		const arrow = await notes.readNote(agent(), 'arrow.md', { section: 'A > B' });
		expect(arrow.content).toBe('# A > B\nx');
	});

	it('says when a path matches nothing', async () => {
		expect(
			await errorMessage(notes.readNote(agent(), 'log.md', { section: '2026-11-30 > Detalhe' }))
		).toMatch(/^No section matches "2026-11-30 > Detalhe"\. In a heading path/);
		expect(
			await errorMessage(notes.readNote(agent(), 'log.md', { section: 'Detalhe > 2026-11-29' }))
		).toMatch(/^No section matches/);
	});

	it('sends headings with the same path to old_text, which works in their parent', async () => {
		const twice = '# Log\n## 2026-11-29\n### Detalhe\na\n## 2026-11-29\n### Detalhe\nb\n';
		await notes.writeNote(site, 'twice.md', twice);
		const message = await errorMessage(
			notes.readNote(agent(), 'twice.md', { section: '2026-11-29 > Detalhe' })
		);
		const line = (n: number) =>
			`- line ${n}: no section value chooses only this heading, because each heading path to it also leads to another heading. To change its text, use operation "replace" with old_text, and section "Log" or no section.`;
		expect(message).toBe(
			[
				'Several sections match "2026-11-29 > Detalhe". Pass one of these values as section:',
				line(3),
				line(6)
			].join('\n')
		);
		const outline = await notes.readNote(agent(), 'twice.md', { outline: true });
		expect(outline.outline?.map((h) => h.section)).toEqual(['Log', null, null, null, null]);
		const r = await notes.editNote(agent(), 'twice.md', {
			operation: 'replace',
			section: 'Log',
			oldText: 'b\n',
			content: 'B\n'
		});
		expect(r.version).toBe(2);
		expect((await notes.readNote(agent(), 'twice.md')).content).toBe(
			'# Log\n## 2026-11-29\n### Detalhe\na\n## 2026-11-29\n### Detalhe\nB\n'
		);
	});
});

describe('scope', () => {
	beforeEach(async () => {
		await notes.writeNote(site, 'Work/plan.md', 'work #job');
		await notes.writeNote(site, 'Home/list.md', 'home');
		await notes.writeNote(site, 'Diary/today.md', 'secret #job');
		await notes.writeNote(site, 'Rules/skill.md', 'rules');
		await notes.writeNote(site, 'root.md', 'root');
		await notes.setFolderFlags(userId, 'Diary', { isPrivate: true });
		await notes.setFolderFlags(userId, 'Rules', { isProtected: true });
	});

	it('hides private folders from agents but not from the site', async () => {
		const agentPaths = (await notes.listNotes(agent())).map((n) => n.path);
		expect(agentPaths).not.toContain('Diary/today.md');
		expect((await notes.listNotes(site)).map((n) => n.path)).toContain('Diary/today.md');
		await expectNoteError(notes.readNote(agent(), 'Diary/today.md'), 'not_found');
		expect((await notes.listFolders(agent())).map((f) => f.path)).not.toContain('Diary');
		expect(await notes.listTags(agent())).toEqual([{ tag: 'job', count: 1 }]);
		expect(await notes.searchNotes(agent(), 'secret')).toEqual([]);
		// Writes into a private folder answer as reads do, so they never tell it exists.
		await expectNoteError(notes.writeNote(agent(), 'Diary/new.md', 'x'), 'not_found');
		await expectNoteError(notes.writeNote(agent(), 'Diary/today.md', 'x'), 'not_found');
		await expectNoteError(notes.createFolder(agent(), 'Diary/Sub'), 'not_found');
		await expectNoteError(notes.moveNote(agent(), 'Work/plan.md', 'Diary/plan.md'), 'not_found');
		await expectNoteError(notes.renameFolder(agent(), 'Work', 'Diary/Work'), 'not_found');
		const hidden = await notes
			.writeNote(agent(), 'Diary/new.md', 'x')
			.catch((err: NoteError) => err.message);
		const missing = await notes
			.readNote(agent(), 'Diary/new.md')
			.catch((err: NoteError) => err.message);
		expect(hidden).toBe(missing);
	});

	it('lets agents read protected folders but not change them', async () => {
		expect((await notes.readNote(agent(), 'Rules/skill.md')).content).toBe('rules');
		await expectNoteError(
			notes.editNote(agent(), 'Rules/skill.md', { operation: 'append', content: 'x' }),
			'read_only'
		);
		await expectNoteError(notes.writeNote(agent(), 'Rules/new.md', 'x'), 'read_only');
		await expectNoteError(notes.deleteNote(agent(), 'Rules/skill.md'), 'read_only');
		await notes.editNote(site, 'Rules/skill.md', { operation: 'append', content: '\nmore' });
	});

	it('limits a connection to its folders', async () => {
		const scoped = agent({ folderPaths: ['Work'] });
		expect((await notes.listNotes(scoped)).map((n) => n.path)).toEqual(['Work/plan.md']);
		expect((await notes.listFolders(scoped)).map((f) => f.path)).toEqual(['Work']);
		await expectNoteError(notes.readNote(scoped, 'Home/list.md'), 'not_found');
		await expectNoteError(notes.readNote(scoped, 'root.md'), 'not_found');
		await expectNoteError(notes.writeNote(scoped, 'Home/x.md', 'x'), 'not_found');
		await notes.writeNote(scoped, 'Work/sub/new.md', 'ok');
	});

	it('refuses every write on a read-only connection', async () => {
		const readOnly = agent({ canWrite: false });
		await expectNoteError(notes.writeNote(readOnly, 'Work/x.md', 'x'), 'read_only');
		await expectNoteError(notes.moveNote(readOnly, 'Work/plan.md', 'Work/p2.md'), 'read_only');
	});
});

describe('move, delete and search', () => {
	it('moves a note and rewrites links to it, keeping headings and aliases, by path for an agent', async () => {
		await notes.writeNote(site, 'Ideas/Old.md', '# Old');
		await notes.writeNote(
			site,
			'a.md',
			'see [[Old]] and [[Ideas/Old#Part|that]] and [[Unrelated]]'
		);
		const r = await notes.moveNote(agent(), 'Ideas/Old.md', 'Archive/New.md');
		expect(r.updatedLinks).toEqual(['a.md']);
		const a = await notes.readNote(site, 'a.md');
		expect(a.content).toBe('see [[Archive/New]] and [[Archive/New#Part|that]] and [[Unrelated]]');
		const meta = await notes.getNoteMetadata(site, 'Archive/New.md');
		expect(meta.backlinks).toEqual(['a.md']);
		await expectNoteError(notes.readNote(site, 'Ideas/Old.md'), 'not_found');
	});

	it('only rewrites links in notes the agent can change, and only reports those', async () => {
		await notes.writeNote(site, 'Work/Salary.md', 'numbers');
		await notes.writeNote(site, 'Work/index.md', '[[salary]]');
		await notes.writeNote(site, 'Home/budget.md', '[[Salary]]');
		await notes.writeNote(site, 'Diary/today.md', '[[Salary]]');
		await notes.writeNote(site, 'Rules/r.md', '[[Salary]]');
		await notes.setFolderFlags(userId, 'Diary', { isPrivate: true });
		await notes.setFolderFlags(userId, 'Rules', { isProtected: true });
		const scoped = agent({ folderPaths: ['Work', 'Rules'] });

		const r = await notes.moveNote(scoped, 'Work/Salary.md', 'Work/Pay.md');
		expect(r.updatedLinks).toEqual(['Work/index.md']);
		expect((await notes.readNote(site, 'Work/index.md')).content).toBe('[[Work/Pay]]');
		expect((await notes.readNote(site, 'Home/budget.md')).content).toBe('[[Salary]]');
		expect((await notes.readNote(site, 'Diary/today.md')).content).toBe('[[Salary]]');
		expect((await notes.readNote(site, 'Rules/r.md')).content).toBe('[[Salary]]');
	});

	it('matches link targets without regard to case for backlinks', async () => {
		await notes.writeNote(site, 'Plan.md', 'p');
		await notes.writeNote(site, 'c.md', '[[plan]]');
		expect((await notes.getNoteMetadata(site, 'Plan.md')).backlinks).toEqual(['c.md']);
	});

	it('does not rewrite bare-name links when another note has the same name', async () => {
		await notes.writeNote(site, 'x/Same.md', '1');
		await notes.writeNote(site, 'y/Same.md', '2');
		await notes.writeNote(site, 'b.md', '[[Same]]');
		const r = await notes.moveNote(site, 'x/Same.md', 'x/Other.md');
		expect(r.updatedLinks).toEqual([]);
	});

	it('refuses to move onto an existing note', async () => {
		await notes.writeNote(site, 'one.md', '1');
		await notes.writeNote(site, 'two.md', '2');
		await expectNoteError(notes.moveNote(site, 'one.md', 'two.md'), 'exists');
	});

	it('moves deleted notes to the recycle bin and frees the path', async () => {
		await notes.writeNote(site, 'gone.md', 'bye');
		await notes.deleteNote(agent(), 'gone.md');
		await expectNoteError(notes.readNote(site, 'gone.md'), 'not_found');
		const again = await notes.writeNote(site, 'gone.md', 'back');
		expect(again.created).toBe(true);
	});

	it('finds notes by words and returns an excerpt', async () => {
		await notes.writeNote(site, 'trip.md', 'We decided to take the night train to Porto.');
		await notes.writeNote(site, 'food.md', 'Cheese and bread.');
		const hits = await notes.searchNotes(site, 'train porto');
		expect(hits.map((h) => h.path)).toEqual(['trip.md']);
		expect(hits[0].excerpt).toContain('**train**');
	});

	it('shows the excerpt as plain text: no front matter, no markdown symbols, the match marked', async () => {
		await notes.writeNote(
			site,
			'kitchen.md',
			'---\ntags: [budget]\nstatus: open\n---\n## The **kitchen** budget\n\n- [ ] Ask [the builder](https://example.test) about the `kitchen` floor\n\n```\nkitchen = 3\n```\n'
		);
		const [hit] = await notes.searchNotes(site, 'kitchen');
		expect(hit.path).toBe('kitchen.md');
		const plain = hit.parts.map((p) => p.text).join('');
		expect(plain).not.toMatch(/tags|status|[#`[\]|]|```|https?:|\*/);
		expect(plain).toContain('Ask the builder about the');
		expect(hit.parts.filter((p) => p.match).map((p) => p.text.toLowerCase())).toContain('kitchen');
		expect(hit.excerpt).toContain('**kitchen**');
		expect(hit.excerpt).not.toContain('\n');
		// A match on the path alone still gives the start of the note, as plain text.
		const [byPath] = await notes.searchNotes(site, 'kitchen.md');
		expect(byPath?.excerpt ?? '').not.toContain('---');
	});
});

describe('a note whose parse is cut (decision 0138)', () => {
	// Quotes nested this deep overflow the call stack of the parse in its worker.
	const deep = `---\ntags: [fm]\n---\n# Title\n\n${'>'.repeat(20_000)} [[Other]] #inline needle`;

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('is stored without front matter or tags, with the links of its text, and found by its words', async () => {
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		await notes.writeNote(site, 'Other.md', 'x');
		const created = await notes.writeNote(agent(), 'Deep.md', deep);
		expect(created.created).toBe(true);
		const [row] = await db
			.select({ id: note.id })
			.from(note)
			.where(and(eq(note.ownerId, userId), eq(note.path, 'Deep.md')));
		// The write answers after at most 2 s of parse; on a busy machine the cut comes after it.
		await vi.waitFor(
			() =>
				expect(warn).toHaveBeenCalledWith(
					{ note: row.id, reason: 'RenderFailed', job: 'analyze' },
					'note parse cut'
				),
			{ timeout: 20_000, interval: 100 }
		);
		expect((await notes.readNote(site, 'Deep.md')).content).toBe(deep);
		const meta = await notes.getNoteMetadata(site, 'Deep.md');
		// The stored links are the targets the wikilink pattern finds in the text.
		expect([meta.frontmatter, meta.tags, meta.links, meta.headings]).toEqual([
			{},
			[],
			['Other'],
			[]
		]);
		expect(meta.metadataPending).toBe(true);
		expect(await pendingOf('Deep.md')).toBe(true);
		expect((await notes.getNoteMetadata(site, 'Other.md')).metadataPending).toBe(false);
		expect((await notes.getNoteMetadata(site, 'Other.md')).backlinks).toEqual(['Deep.md']);
		expect(await notes.listTags(site)).toEqual([]);
		// The search reads the text itself; the excerpt is the markdown.
		const [hit] = await notes.searchNotes(site, 'needle');
		expect(hit.path).toBe('Deep.md');
		expect(hit.excerpt).toContain('**needle**');
		// An edit stores the same.
		await notes.editNote(agent(), 'Deep.md', { operation: 'append', content: '\n#more' });
		expect((await notes.getNoteMetadata(site, 'Deep.md')).tags).toEqual([]);
	}, 60_000);

	it('has no outline and no sections, and says what to do instead', async () => {
		vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		await notes.writeNote(site, 'Deep.md', deep);
		const cut =
			/^The headings of "Deep\.md" could not be read now: the server is busy, or the note is too slow or too deeply nested to parse\. Try again in a few minutes\. If it fails again, /;
		await expect(notes.readNote(agent(), 'Deep.md', { outline: true })).rejects.toThrow(cut);
		await expect(notes.readNote(agent(), 'Deep.md', { section: 'Title' })).rejects.toThrow(
			/If it fails again, read the whole note instead\.$/
		);
		const edit = notes.editNote(agent(), 'Deep.md', {
			operation: 'append',
			section: 'Title',
			content: 'x'
		});
		await expect(edit).rejects.toThrow(cut);
		await expect(edit).rejects.toThrow(
			/If it fails again, edit it with old_text and no section, or write the whole note\.$/
		);
		await expectNoteError(edit, 'invalid_request');
		// Without a section the edit goes through.
		const r = await notes.editNote(agent(), 'Deep.md', {
			operation: 'replace',
			oldText: 'needle',
			content: 'pin'
		});
		expect(r.version).toBe(2);
	}, 60_000);
});

describe('pending metadata (decision 0138)', () => {
	const limits = structuredClone(parseLimits);

	// The job's lock sits on the connection of the process lock.
	beforeAll(() => holdProcessLock({ secret: 'n'.repeat(64), secretFromFile: false }));
	afterAll(releaseProcessLock);

	/** The stored metadata of one of the test person's notes. */
	async function stored(path: string, owner = userId) {
		const [row] = await db
			.select({
				content: note.content,
				tags: note.tags,
				links: note.links,
				pending: note.metaPending,
				attempts: note.metaAttempts,
				retryAt: note.metaRetryAt,
				plain: note.plainText
			})
			.from(note)
			.where(and(eq(note.ownerId, owner), eq(note.path, path), isNull(note.deletedAt)));
		return row;
	}

	/** As after a write whose parse was cut: the metadata marked pending. */
	async function markPending(
		path: string,
		owner = userId,
		set: Partial<typeof note.$inferInsert> = {}
	) {
		await db
			.update(note)
			.set({ metaPending: true, plainText: null, ...set })
			.where(and(eq(note.ownerId, owner), eq(note.path, path)));
	}

	async function idOf(path: string, owner = userId): Promise<string> {
		const [row] = await db
			.select({ id: note.id })
			.from(note)
			.where(and(eq(note.ownerId, owner), eq(note.path, path), isNull(note.deletedAt)));
		return row.id;
	}

	beforeEach(async () => {
		// The job reads every person's pending notes: start with none from earlier tests.
		await db.update(note).set({ metaPending: false }).where(eq(note.metaPending, true));
	});

	afterEach(() => {
		Object.assign(parseLimits, structuredClone(limits));
		vi.restoreAllMocks();
	});

	it("leaves another person's writes fresh while one person's slow writes wait their turn", async () => {
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		parseLimits.timeLimitMs = 1000;
		// Room for a busy machine, and still less than the 4 slow parses one after the other.
		parseLimits.maxWaitMs.write = 3000;
		// The job's parses wait for a second idle worker, which a replaced worker takes a moment
		// to be again.
		parseLimits.maxWaitMs.background = 10_000;
		const otherId = await createUser();
		const other = siteScope(otherId);
		await notes.writeNote(other, 'Plan.md', '---\ntags: [old]\n---\n# Plan\n\n[[Menu]]\n');
		// One person starts 4 slow writes at once (a front matter of YAML tags, seconds to parse);
		// another person writes 300 ms later.
		const hostile = `---\n${'!a '.repeat(80_000)}\n---\n`;
		const writes = Array.from({ length: 4 }, (_, i) =>
			notes.writeNote(site, `Hostile ${i}.md`, hostile)
		);
		await new Promise((resolve) => setTimeout(resolve, 300));
		const written = await notes.writeNote(
			other,
			'Plan.md',
			'---\ntags: [new]\n---\n# Plan\n\n[[Recipes]]\n'
		);
		expect(written.version).toBe(2);
		// The slow person runs one parse at a time, so the other worker parses this write without
		// waiting for those parses; the write answers after at most 2 s, its parse may end later.
		await vi.waitFor(
			async () =>
				expect(await stored('Plan.md', otherId)).toMatchObject({
					tags: ['new'],
					links: ['Recipes'],
					pending: false
				}),
			{ timeout: 3500, interval: 100 }
		);
		await Promise.all(writes);
		// Their texts are stored; their parses were cut (time, or no turn in time), now pending. A
		// parse cut by time counts as the note's first try; one that found no worker counts none.
		for (let i = 0; i < 4; i++) {
			const path = `Hostile ${i}.md`;
			const id = await idOf(path);
			await vi.waitFor(
				async () => {
					const cut = warn.mock.calls.find(
						([fields, line]) =>
							line === 'note parse cut' && (fields as { note?: string }).note === id
					);
					expect(cut).toBeDefined();
					const tries = (cut?.[0] as { reason: string }).reason === 'RenderBusy' ? 0 : 1;
					expect(await stored(path)).toMatchObject({
						content: hostile,
						pending: true,
						attempts: tries
					});
				},
				{ timeout: 20_000, interval: 100 }
			);
		}

		const now = new Date(Date.now() + REPARSE_BACKOFF_MS + 60_000);
		expect(await reparsePendingNotes(now, { budgetMs: 60_000 })).toEqual({ parsed: 0, cut: 4 });
		// A note cut again stays pending, waits, and one log line names it by its id.
		const hostileId = await idOf('Hostile 0.md');
		const { attempts } = await stored('Hostile 0.md');
		const retryAt = new Date(now.getTime() + reparseBackoffMs(attempts));
		expect(await stored('Hostile 0.md')).toMatchObject({ pending: true, retryAt });
		expect(warn).toHaveBeenCalledWith(
			{ note: hostileId, reason: 'RenderTimeout', attempts, retryAt: retryAt.toISOString() },
			'note metadata still pending'
		);
		expect(JSON.stringify(warn.mock.calls)).not.toContain('Hostile');
		// Nothing is due before its time; after it, the wait doubles.
		expect(await reparsePendingNotes(now)).toEqual({ parsed: 0, cut: 0 });
		expect(reparseBackoffMs(2)).toBe(2 * REPARSE_BACKOFF_MS);
		expect(reparseBackoffMs(100)).toBe(REPARSE_MAX_BACKOFF_MS);
	}, 90_000);

	it('serves one note per person per turn: one person with 40 pending notes delays no one', async () => {
		const otherId = await createUser();
		// Starter-vault notes: past the note limit of a free plan.
		for (let i = 0; i < 40; i++) {
			await notes.writeNote(site, `A/${i}.md`, `#a${i}`, { template: true });
		}
		await notes.writeNote(siteScope(otherId), 'B.md', '#b');
		// A's notes are older, so a queue in order would serve B last.
		await markPending('B.md', otherId);
		await db
			.update(note)
			.set({ metaPending: true, updatedAt: new Date(Date.now() - 3_600_000) })
			.where(eq(note.ownerId, userId));
		const run = vi.spyOn(workerPool(), 'run');
		expect(await reparsePendingNotes(new Date())).toEqual({ parsed: 41, cut: 0 });
		const order = run.mock.calls.map(([job]) => (job.kind === 'analyze' ? job.path : ''));
		expect(order.slice(0, 2)).toContain('B.md');
		expect(await stored('B.md', otherId)).toMatchObject({ tags: ['b'], pending: false });
	}, 30_000);

	it('stops after 5 cut parses, and tries again after the next write, whose cut parse is a try', async () => {
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		// Quotes nested this deep overflow the call stack of the parse in its worker.
		const deep = `${'>'.repeat(20_000)} x`;
		await notes.writeNote(site, 'Deep.md', deep);
		// The write's own parse is cut: its first try.
		await vi.waitFor(async () => expect(await stored('Deep.md')).toMatchObject({ attempts: 1 }), {
			timeout: 20_000,
			interval: 100
		});
		await markPending('Deep.md', userId, {
			metaAttempts: REPARSE_MAX_ATTEMPTS - 1,
			metaRetryAt: null
		});
		const now = new Date();
		expect(await reparsePendingNotes(now)).toEqual({ parsed: 0, cut: 1 });
		expect(await stored('Deep.md')).toMatchObject({
			pending: true,
			attempts: REPARSE_MAX_ATTEMPTS,
			retryAt: null
		});
		expect(warn).toHaveBeenCalledWith(
			{ note: await idOf('Deep.md'), reason: 'RenderFailed', attempts: 5, retryAt: null },
			'note metadata left pending until the next write'
		);
		const later = new Date(now.getTime() + REPARSE_MAX_BACKOFF_MS * 2);
		expect(await reparsePendingNotes(later)).toEqual({ parsed: 0, cut: 0 });
		// A write starts the count again, and its own parse, cut, is the first try: the job waits
		// the first back-off before it parses the note again, so a write costs one parse.
		const run = vi.spyOn(workerPool(), 'run');
		const edited = new Date();
		await notes.editNote(site, 'Deep.md', { operation: 'append', content: '\nmore' });
		await vi.waitFor(
			async () => expect(await stored('Deep.md')).toMatchObject({ pending: true, attempts: 1 }),
			{ timeout: 20_000, interval: 100 }
		);
		const retryAt = (await stored('Deep.md')).retryAt?.getTime() ?? 0;
		expect(retryAt).toBeGreaterThanOrEqual(edited.getTime() + REPARSE_BACKOFF_MS);
		expect(await reparsePendingNotes(new Date())).toEqual({ parsed: 0, cut: 0 });
		expect(run).toHaveBeenCalledTimes(1);
		run.mockRestore();
		expect(await reparsePendingNotes(later)).toEqual({ parsed: 0, cut: 1 });
		expect(await stored('Deep.md')).toMatchObject({ pending: true, attempts: 2 });
		await notes.writeNote(site, 'Deep.md', '# Fine #ok');
		expect(await stored('Deep.md')).toMatchObject({ tags: ['ok'], pending: false, attempts: 0 });
	}, 30_000);

	it('stores nothing the database cannot hold from a parse', async () => {
		// A YAML escape gives the character in a key, a value, a tag and a list item.
		const escape = ['\\', 'u', '0', '0', '0', '0'].join('');
		const content = `---\n"k${escape}": "v${escape}"\ntags: ["t${escape}"]\nlist:\n  - "i${escape}"\n---\nbody`;
		await notes.writeNote(site, 'Unstorable.md', content);
		await vi.waitFor(async () => expect((await stored('Unstorable.md')).pending).toBe(false), {
			timeout: 20_000,
			interval: 100
		});
		const metaOf = async () => {
			const [meta] = await db
				.select({ frontmatter: note.frontmatter, tags: note.tags })
				.from(note)
				.where(and(eq(note.ownerId, userId), eq(note.path, 'Unstorable.md')));
			return meta;
		};
		expect(await metaOf()).toEqual({
			frontmatter: { 'k�': 'v�', tags: ['t�'], list: ['i�'] },
			tags: ['t�']
		});
		// The background job stores the same, plain text included.
		parsesWithPlainText(`p${String.fromCharCode(0)}q${String.fromCharCode(0xd800)}`);
		await markPending('Unstorable.md', userId, { tags: [], frontmatter: {} });
		expect(await reparsePendingNotes(new Date())).toEqual({ parsed: 1, cut: 0 });
		expect(await metaOf()).toMatchObject({ tags: ['t�'] });
		expect(await stored('Unstorable.md')).toMatchObject({ pending: false, plain: 'p�q�' });
	}, 30_000);

	it('goes on with the pass when one note cannot be stored', async () => {
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		const otherId = await createUser();
		await notes.writeNote(site, 'One.md', 'one #one');
		await notes.writeNote(siteScope(otherId), 'Two.md', 'two #two');
		for (const [path, owner] of [
			['One.md', userId],
			['Two.md', otherId]
		] as const) {
			await vi.waitFor(async () => expect((await stored(path, owner)).pending).toBe(false), {
				timeout: 20_000,
				interval: 100
			});
			await markPending(path, owner, { tags: [] });
		}
		// The store of the first note fails, with the note's text in the error's parameters.
		vi.spyOn(db, 'update').mockImplementationOnce(() => {
			throw failedStore();
		});
		expect(await reparsePendingNotes(new Date(), { budgetMs: 60_000 })).toEqual({
			parsed: 1,
			cut: 1
		});
		// That note counts a try and waits; the other note is stored.
		const left = [await stored('One.md'), await stored('Two.md', otherId)];
		const failed = left.filter((meta) => meta.pending);
		expect(failed).toHaveLength(1);
		expect(failed[0]).toMatchObject({ attempts: 1, tags: [] });
		expect(failed[0].retryAt).not.toBeNull();
		expect(left.filter((meta) => !meta.pending)).toHaveLength(1);
		// The log has the note's id and the error, and nothing of the note's text.
		expect(warn).toHaveBeenCalledWith(
			{
				note: expect.any(String) as string,
				err: expect.objectContaining({ code: '22P05' }) as unknown
			},
			'note metadata could not be stored'
		);
		expect(written(warn)).not.toContain('SECRET');
		// The next pass leaves it until its back-off is over.
		expect(await reparsePendingNotes(new Date(), { budgetMs: 60_000 })).toEqual({
			parsed: 0,
			cut: 0
		});
	}, 30_000);

	it('stores the metadata of a read whose parse finishes, and leaves the page metadata to the job', async () => {
		await notes.writeNote(site, 'Read.md', '---\ntags: [x]\n---\n# H\n');
		await markPending('Read.md', userId, { tags: [] });
		await notes.getNoteMetadata(site, 'Read.md');
		expect(await stored('Read.md')).toMatchObject({ tags: ['x'], pending: true, plain: null });
		await markPending('Read.md', userId, { tags: [] });
		await notes.readNote(agent(), 'Read.md', { outline: true });
		expect(await stored('Read.md')).toMatchObject({ tags: ['x'], pending: true, plain: null });
		// The job has given up on the note: the read's parse ends the wait, with the plain text.
		await markPending('Read.md', userId, { tags: [], metaAttempts: REPARSE_MAX_ATTEMPTS });
		await notes.readNote(agent(), 'Read.md', { outline: true });
		expect(await stored('Read.md')).toMatchObject({ tags: ['x'], pending: false, plain: 'H' });
	});

	it('rewrites links on a move without a parse, keeps the metadata when the front matter stays, and leaves the plain text to the job', async () => {
		await notes.writeNote(site, 'Old/Target.md', '# T');
		await notes.writeNote(site, 'Linker.md', 'See [[Old/Target]] #a');
		await notes.writeNote(site, 'Plain.md', 'Also [[Old/Target]]');
		await notes.writeNote(site, 'Front.md', '---\nup: "[[Old/Target]]"\n---\n[[Old/Target]] #f');
		// A pending note the job has tried 3 times already, due again.
		const retryAt = new Date(Date.now() - 60_000);
		await markPending('Linker.md', userId, { metaAttempts: 3, metaRetryAt: retryAt });
		// Notes that are not pending, with the tries of a fill that was cut.
		await db
			.update(note)
			.set({ metaAttempts: 2, metaRetryAt: new Date(Date.now() + 3_600_000) })
			.where(and(eq(note.ownerId, userId), inArray(note.path, ['Plain.md', 'Front.md'])));
		const run = vi.spyOn(workerPool(), 'run');
		const moved = await notes.moveNote(site, 'Old/Target.md', 'New/Target.md');
		expect(run).not.toHaveBeenCalled();
		expect(moved.updatedLinks.sort()).toEqual(['Front.md', 'Linker.md', 'Plain.md']);
		// A pending note stays pending, with the links of its new text, and keeps its tries: a
		// link rewrite does not change how slow the note is to parse.
		expect(await stored('Linker.md')).toMatchObject({
			content: 'See [[New/Target]] #a',
			links: ['New/Target'],
			pending: true,
			attempts: 3,
			retryAt
		});
		// A rewrite in the body keeps the stored metadata, with the links rewritten, and is pending
		// for its plain text and page metadata, which need a parse, due at once: the tries of the
		// fill do not hold the pending job back.
		expect(await stored('Plain.md')).toMatchObject({
			links: ['New/Target'],
			tags: [],
			pending: true,
			plain: null,
			attempts: 0,
			retryAt: null
		});
		// A rewrite in the front matter waits for a parse, due at once for the same reason.
		expect(await stored('Front.md')).toMatchObject({
			links: ['New/Target'],
			tags: ['f'],
			pending: true,
			attempts: 0,
			retryAt: null
		});
		run.mockRestore();
		expect((await notes.getNoteMetadata(site, 'New/Target.md')).backlinks).toEqual([
			'Front.md',
			'Linker.md',
			'Plain.md'
		]);
		expect(await reparsePendingNotes(new Date())).toEqual({ parsed: 3, cut: 0 });
		expect(await stored('Front.md')).toMatchObject({ links: ['New/Target'], pending: false });
		expect(await stored('Plain.md')).toMatchObject({ pending: false, plain: 'Also New/Target' });
	}, 30_000);

	it('renames a folder without reading or locking pending notes that do not link to it', async () => {
		for (let i = 0; i < 12; i++) await notes.writeNote(site, `Dir/${i}.md`, `# ${i}`);
		for (let i = 0; i < 12; i++) await notes.writeNote(site, `Other/${i}.md`, `#x [[Elsewhere]]`);
		await db
			.update(note)
			.set({ metaPending: true })
			.where(and(eq(note.ownerId, userId), sql`${note.path} like 'Other/%'`));
		// Another transaction holds a lock on a pending note: a move that read pending notes with
		// FOR UPDATE would wait for it.
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		let locked = () => {};
		const isLocked = new Promise<void>((resolve) => (locked = resolve));
		const holder = db.transaction(async (tx) => {
			await tx
				.select({ id: note.id })
				.from(note)
				.where(and(eq(note.ownerId, userId), eq(note.path, 'Other/0.md')))
				.for('update');
			locked();
			await held;
		});
		await isLocked;
		try {
			const rename = notes.renameFolder(site, 'Dir', 'Moved');
			const outcome = await Promise.race([
				rename.then(() => 'renamed'),
				new Promise((resolve) => setTimeout(() => resolve('blocked'), 5000))
			]);
			expect(outcome).toBe('renamed');
		} finally {
			release();
			await holder;
		}
		expect(await stored('Other/0.md')).toMatchObject({
			pending: true,
			content: '#x [[Elsewhere]]'
		});
	}, 30_000);

	it('fixes the moved links of a pending note, and parses it after the commit', async () => {
		await notes.writeNote(site, 'Old/T.md', '# T');
		await notes.moveNote(site, 'Old/T.md', 'New/T.md');
		await notes.writeNote(site, 'Linker.md', 'See [[Old/T]]');
		await markPending('Linker.md');
		const fixed = await notes.repairMovedLinks(site, 'Linker.md');
		expect(fixed.fixed).toBe(1);
		expect(await stored('Linker.md')).toMatchObject({
			content: 'See [[New/T]]',
			links: ['New/T'],
			pending: false
		});
	});

	it('reads a link with an escaped bar (in a table) as the parse does, and moves it', async () => {
		await notes.writeNote(site, 'Old.md', '# O');
		const row = (link: string) => `| a | b |\n| - | - |\n| ${link} | x |\n`;
		// Stored before any parse: the links the wikilink pattern finds in the text.
		const busy = vi.spyOn(workerPool(), 'run').mockRejectedValue(new RenderBusy('busy'));
		vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		await notes.writeNote(site, 'Table.md', row('[[Old\\|alias]] [[Old#Part\\|p]]'));
		expect(await stored('Table.md')).toMatchObject({ links: ['Old'], pending: true });
		busy.mockRestore();
		await notes.moveNote(site, 'Old.md', 'New.md');
		expect(await stored('Table.md')).toMatchObject({
			content: row('[[New\\|alias]] [[New#Part\\|p]]'),
			links: ['New']
		});
		expect(await reparsePendingNotes(new Date())).toEqual({ parsed: 1, cut: 0 });
		expect(await stored('Table.md')).toMatchObject({ links: ['New'], pending: false });
	});

	it('counts no try when the pool closes or has no free worker, at a write or in the job', async () => {
		vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		const run = vi
			.spyOn(workerPool(), 'run')
			.mockRejectedValue(new RenderClosed('the render pool is closed'));
		await notes.writeNote(site, 'Closed.md', '#c');
		const untried = { pending: true, attempts: 0, retryAt: null };
		expect(await stored('Closed.md')).toMatchObject(untried);
		// The pass ends at the closed pool, and the note is due at the next one.
		expect(await reparsePendingNotes(new Date())).toEqual({ parsed: 0, cut: 0 });
		expect(await stored('Closed.md')).toMatchObject(untried);
		run.mockRejectedValue(new RenderBusy('busy'));
		expect(await reparsePendingNotes(new Date())).toEqual({ parsed: 0, cut: 0 });
		expect(await stored('Closed.md')).toMatchObject(untried);
		run.mockRestore();
		expect(await reparsePendingNotes(new Date())).toEqual({ parsed: 1, cut: 0 });
		expect(await stored('Closed.md')).toMatchObject({ tags: ['c'], pending: false });
	});

	it('starts each pass with the owner after the one the last pass served', async () => {
		const otherId = await createUser();
		for (const name of ['A', 'B']) {
			await notes.writeNote(site, `Mine ${name}.md`, '#m');
			await notes.writeNote(siteScope(otherId), `Theirs ${name}.md`, '#t');
		}
		await markPending('Mine A.md');
		await markPending('Mine B.md');
		await markPending('Theirs A.md', otherId);
		await markPending('Theirs B.md', otherId);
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
		const parsedOf = async (prefix: string, owner: string) => {
			const rows = [await stored(`${prefix} A.md`, owner), await stored(`${prefix} B.md`, owner)];
			return rows.filter((row) => !row.pending).length;
		};
		expect(await reparsePendingNotes(new Date())).toEqual({ parsed: 1, cut: 0 });
		late = false;
		expect(await reparsePendingNotes(new Date())).toEqual({ parsed: 1, cut: 0 });
		// Each owner got one parse: the second pass did not start with the first one's owner.
		expect([await parsedOf('Mine', userId), await parsedOf('Theirs', otherId)]).toEqual([1, 1]);
	});

	it('serves every owner before it serves one twice, when a turn takes fewer owners than wait', async () => {
		const ids = [userId, await createUser(), await createUser()];
		for (const id of ids) {
			for (const name of ['One', 'Two']) {
				await notes.writeNote(siteScope(id), `${name}.md`, '#t');
				await markPending(`${name}.md`, id);
			}
		}
		const pool = workerPool();
		const real = pool.run.bind(pool);
		const order: string[] = [];
		vi.spyOn(pool, 'run').mockImplementation((...args: Parameters<typeof real>) => {
			if (args[0].kind === 'analyze') order.push(args[0].path);
			return real(...args);
		});
		expect(await reparsePendingNotes(new Date(), { ownersPerTurn: 2 })).toEqual({
			parsed: 6,
			cut: 0
		});
		// The first note of each owner comes before the second note of any.
		expect(order.slice(0, 3)).toEqual(['One.md', 'One.md', 'One.md']);
	});

	it("queues the parse of a write under the note's key with the version it stored", async () => {
		const pool = workerPool();
		const real = pool.run.bind(pool);
		const latest: unknown[] = [];
		vi.spyOn(pool, 'run').mockImplementation((...args: Parameters<typeof real>) => {
			if (args[0].kind === 'analyze') latest.push(args[2]?.latest);
			return real(...args);
		});
		await notes.writeNote(site, 'Versions.md', '#one');
		await notes.writeNote(site, 'Versions.md', '#two');
		const key = `note:${await idOf('Versions.md')}`;
		expect(latest).toEqual([
			{ key, version: 1 },
			{ key, version: 2 }
		]);
	});

	it('counts no cut for a note that changed while its parse was cut', async () => {
		vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		await notes.writeNote(site, 'Moved.md', '#m');
		await markPending('Moved.md');
		vi.spyOn(workerPool(), 'run').mockImplementation(async () => {
			await db
				.update(note)
				.set({ version: sql`${note.version} + 1` })
				.where(and(eq(note.ownerId, userId), eq(note.path, 'Moved.md')));
			throw new RenderTimeout('too slow');
		});
		expect(await reparsePendingNotes(new Date())).toEqual({ parsed: 0, cut: 0 });
		expect(await stored('Moved.md')).toMatchObject({ pending: true, attempts: 0 });
	});

	it("parses another owner's note on the next pass when one owner's parse finds no free worker", async () => {
		vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		// Three owners by order of id: the first one only sets where the job stands.
		const ids = [userId, await createUser(), await createUser()].sort();
		const [first, busyOwner, other] = ids;
		await notes.writeNote(siteScope(first), 'First.md', '#f');
		await notes.writeNote(siteScope(busyOwner), 'Busy.md', '#b');
		await notes.writeNote(siteScope(other), 'Other.md', '#o');
		await markPending('First.md', first);
		expect(await reparsePendingNotes(new Date())).toEqual({ parsed: 1, cut: 0 });
		await markPending('Busy.md', busyOwner);
		await markPending('Other.md', other);
		const pool = workerPool();
		const real = pool.run.bind(pool);
		// The key of the busy owner is taken: their parse never finds a free worker.
		vi.spyOn(pool, 'run').mockImplementation((...args: Parameters<typeof real>) => {
			const [job] = args;
			return job.kind === 'analyze' && job.path === 'Busy.md'
				? Promise.reject(new RenderBusy('busy'))
				: real(...args);
		});
		// The pass ends at the busy owner, and the next one starts with the owner after them.
		expect(await reparsePendingNotes(new Date())).toEqual({ parsed: 0, cut: 0 });
		expect(await reparsePendingNotes(new Date())).toEqual({ parsed: 1, cut: 0 });
		expect(await stored('Other.md', other)).toMatchObject({ tags: ['o'], pending: false });
		expect(await stored('Busy.md', busyOwner)).toMatchObject({ pending: true, attempts: 0 });
	});

	it('counts two cut parses of one version as two tries', async () => {
		await notes.writeNote(site, 'Race.md', '#r');
		await markPending('Race.md');
		const [row] = await db
			.select({ id: note.id, version: note.version })
			.from(note)
			.where(and(eq(note.ownerId, userId), eq(note.path, 'Race.md')));
		await Promise.all([countCutParse(row), countCutParse(row)]);
		expect(await stored('Race.md')).toMatchObject({ pending: true, attempts: 2 });
	});

	it('parses a pending note once and counts one try when two passes of the job start at the same time', async () => {
		vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		await notes.writeNote(site, 'Twice.md', '#t');
		await markPending('Twice.md');
		const pool = workerPool();
		const real = pool.run.bind(pool);
		let parses = 0;
		// The parse of this note is cut, after long enough for the other pass to start.
		vi.spyOn(pool, 'run').mockImplementation(async (...args: Parameters<typeof real>) => {
			const [job] = args;
			if (job.kind !== 'analyze' || job.path !== 'Twice.md') return real(...args);
			parses++;
			await new Promise((resolve) => setTimeout(resolve, 300));
			throw new RenderTimeout('too slow');
		});
		const pass = () => withReparseLock(() => reparsePendingNotes(new Date()));
		const results = await Promise.all([pass(), pass()]);
		expect(results.filter((result) => result === null)).toHaveLength(1);
		expect(parses).toBe(1);
		expect(await stored('Twice.md')).toMatchObject({ pending: true, attempts: 1 });
	});

	it('answers a write after about 2 s when the workers are busy, and parses it after', async () => {
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		parseLimits.timeLimitMs = 3000;
		// Two other people's slow writes hold both workers for 3 s each.
		const hostile = `---\n${'!a '.repeat(80_000)}\n---\n`;
		const others = await Promise.all([createUser(), createUser()]);
		const busy = others.map((id) => notes.writeNote(siteScope(id), 'Slow.md', hostile));
		await new Promise((resolve) => setTimeout(resolve, 500));
		const started = performance.now();
		await notes.writeNote(site, 'Quick.md', '---\ntags: [q]\n---\n#quick');
		const took = performance.now() - started;
		expect(took).toBeGreaterThanOrEqual(notes.WRITE_PARSE_WAIT_MS - 50);
		expect(took).toBeLessThan(notes.WRITE_PARSE_WAIT_MS + 1500);
		expect(await stored('Quick.md')).toMatchObject({ tags: [], pending: true });
		// This person's slow note answers as soon, and its parse, cut later, leaves it pending.
		await notes.writeNote(site, 'Slow.md', hostile);
		expect(await stored('Slow.md')).toMatchObject({ pending: true });
		const quickDone = async () =>
			expect(await stored('Quick.md')).toMatchObject({ pending: false });
		await vi.waitFor(quickDone, { timeout: 20_000, interval: 100 });
		expect((await stored('Quick.md')).tags.sort()).toEqual(['q', 'quick']);
		const slowId = await idOf('Slow.md');
		await vi.waitFor(
			() =>
				expect(warn).toHaveBeenCalledWith(
					{ note: slowId, reason: 'RenderTimeout', job: 'analyze' },
					'note parse cut'
				),
			{ timeout: 20_000, interval: 100 }
		);
		expect(await stored('Slow.md')).toMatchObject({ pending: true });
		await Promise.all(busy);
	}, 60_000);

	it('restores with correct links, inside a caller’s transaction too (a team admin’s restore)', async () => {
		await notes.writeNote(site, 'R.md', '#one [[A]]');
		await notes.writeNote(site, 'R.md', '#two [[B]]');
		await restoreVersion(userId, 'R.md', 1);
		expect(await stored('R.md')).toMatchObject({ tags: ['one'], links: ['A'], pending: false });
		const { restored } = await db.transaction((tx) => restoreVersion(userId, 'R.md', 2, { tx }));
		// Until the parse, the links of the restored text, and the tags of the one before.
		expect(await stored('R.md')).toMatchObject({
			content: '#two [[B]]',
			tags: ['one'],
			links: ['B'],
			pending: true
		});
		await parseRestored(restored, userId);
		expect(await stored('R.md')).toMatchObject({ tags: ['two'], links: ['B'], pending: false });
	});
});

describe('search excerpts from the stored plain text (decision 0148)', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	async function row(path: string, owner = userId) {
		const [found] = await db
			.select({
				id: note.id,
				content: note.content,
				plain: note.plainText,
				pending: note.metaPending,
				attempts: note.metaAttempts,
				version: note.version,
				updatedAt: note.updatedAt
			})
			.from(note)
			.where(and(eq(note.ownerId, owner), eq(note.path, path), isNull(note.deletedAt)));
		return found;
	}

	/** Waits until the parse of each write has stored its metadata and plain text. */
	async function parsed(...paths: string[]): Promise<void> {
		await vi.waitFor(
			async () => {
				for (const path of paths) expect((await row(path))?.pending).toBe(false);
			},
			{ timeout: 20_000, interval: 100 }
		);
	}

	/** As a note stored before the plain text existed: its metadata parsed, no plain text. */
	async function withoutPlainText(path: string, owner = userId): Promise<void> {
		await db
			.update(note)
			.set({ plainText: null })
			.where(and(eq(note.ownerId, owner), eq(note.path, path)));
	}

	/**
	 * A new process with no record of the fill of the plain text, where the notes of other tests
	 * have their plain text, so that a pass sees only the notes of this test. The fill of the page
	 * metadata is over (`page-meta.spec.ts` tests it).
	 */
	async function freshFill(): Promise<void> {
		await db
			.update(note)
			.set({ plainText: '' })
			.where(and(isNull(note.plainText), eq(note.metaPending, false)));
		await db
			.delete(operationRun)
			.where(inArray(operationRun.kind, [PLAIN_TEXT_RUN, PAGE_META_RUN]));
		await db.insert(operationRun).values({ kind: PAGE_META_RUN });
		resetFill();
	}

	/** How many times the end of the fill is recorded. */
	async function runRecorded(): Promise<number> {
		const runs = await db
			.select({ id: operationRun.id })
			.from(operationRun)
			.where(eq(operationRun.kind, PLAIN_TEXT_RUN));
		return runs.length;
	}

	it('stores the plain text from the parse of each write, as a fresh parse gives it', async () => {
		const texts: Record<string, string> = {
			'A.md': '---\ntags: [x]\ndescription: d\n---\n# Title\n\n**Bold** and _em_ and ~~gone~~',
			'B.md': '- [ ] Ask [the builder](https://example.test) about [[Tiles|the tiles]]\n- `code`',
			'C.md':
				'| a | b |\n| - | - |\n| 1 | 2 |\n\n> quote ^[inline] <!-- hidden -->\n\n```\nx = 1\n```',
			'D.md': `${'word '.repeat(20_000)}\n\n![alt text](i.png) [[Other]] #tag`
		};
		for (const [path, content] of Object.entries(texts)) await notes.writeNote(site, path, content);
		await parsed(...Object.keys(texts));
		for (const [path, content] of Object.entries(texts)) {
			expect((await row(path)).plain).toBe(plainText(content));
		}
		expect((await row('A.md')).plain).toBe('Title\nBold and em and gone');
		// Each write stores the plain text of its own text.
		await notes.editNote(site, 'A.md', { operation: 'append', content: '\n\nMore **text**' });
		await parsed('A.md');
		expect((await row('A.md')).plain).toBe('Title\nBold and em and gone\nMore text');
		// Shipped starter notes are parsed on the event loop and stored with it, not pending.
		await notes.createTemplateNotes(userId, [{ path: 'Start.md', content: '# Start\n\n**Go**' }]);
		expect(await row('Start.md')).toMatchObject({ plain: 'Start\nGo', pending: false });
	}, 30_000);

	it("logs the note's id and no note text when the store after a write fails", async () => {
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		// The store fails with the note's text in the error's parameters.
		vi.spyOn(db, 'update').mockImplementationOnce(() => {
			throw failedStore();
		});
		await notes.writeNote(site, 'Leak.md', 'SECRET TEXT');
		const { id } = await row('Leak.md');
		await vi.waitFor(() =>
			expect(warn).toHaveBeenCalledWith(
				{ note: id, err: expect.objectContaining({ code: '22P05' }) as unknown },
				'note metadata not stored'
			)
		);
		expect(written(warn)).not.toContain('SECRET');
		expect(await row('Leak.md')).toMatchObject({ pending: true });
	}, 30_000);

	it('searches large notes without a parse, and gives plain excerpts', async () => {
		const part = (n: number) =>
			`## Part ${n}\n\nThe **kitchen** plan, see [the list](https://example.test/${n}) and \`code\` and _more_.\n\n- [ ] a task about **tiles** and [[Floor|the floor]]\n- one more item\n\n`;
		// About 120 KB each.
		const big = (i: number) => Array.from({ length: 600 }, (_, n) => part(i * 1000 + n)).join('');
		const paths = Array.from({ length: 8 }, (_, i) => `Big ${i}.md`);
		for (const [i, path] of paths.entries()) await notes.writeNote(site, path, big(i));
		await parsed(...paths);
		const run = vi.spyOn(workerPool(), 'run');
		const hits = await notes.searchNotes(site, 'tiles', 50);
		expect(run).not.toHaveBeenCalled();
		expect(hits.map((h) => h.path).sort()).toEqual(paths);
		for (const hit of hits) {
			const text = hit.parts.map((p) => p.text).join('');
			expect(text).not.toMatch(/[*#`[\]|_]|https?:|\]\(/);
			expect(hit.parts.filter((p) => p.match).map((p) => p.text)).toContain('tiles');
			// `**` marks the matches and nothing else.
			expect(hit.excerpt).toContain('**tiles**');
			expect(hit.excerpt.replaceAll('**tiles**', '')).not.toContain('*');
		}
	}, 60_000);

	it('gives a pending note an excerpt without a parse and with every `*` of the note escaped', async () => {
		await notes.writeNote(
			site,
			'Bold.md',
			'---\ndescription: d\n---\n# Title\n\n2*3 **Strong** words, *one* and ***two*** and a needle\n'
		);
		await parsed('Bold.md');
		// As after a write whose parse was cut: pending, no plain text.
		await db
			.update(note)
			.set({ metaPending: true, plainText: null })
			.where(and(eq(note.ownerId, userId), eq(note.path, 'Bold.md')));
		const run = vi.spyOn(workerPool(), 'run');
		const [hit] = await notes.searchNotes(site, 'needle');
		expect(run).not.toHaveBeenCalled();
		expect(hit.path).toBe('Bold.md');
		expect(hit.excerpt).toContain('**needle**');
		expect(hit.excerpt.replaceAll('**needle**', '').replaceAll('\\*', '')).not.toContain('*');
		expect(hit.excerpt).toContain('2\\*3 \\*\\*Strong\\*\\* words');
		const text = hit.parts.map((p) => p.text).join('');
		expect(text).not.toContain('description');
		expect(text).toContain('2*3 **Strong** words, *one* and ***two*** and a needle');
	});

	it('keeps `**` out of an excerpt line for stored plain text with stars of its own', async () => {
		await notes.writeNote(
			site,
			'Stars.md',
			'call `f(**kwargs)` and \\*\\*not bold\\*\\* and a needle'
		);
		await parsed('Stars.md');
		expect((await row('Stars.md')).plain).toContain('**kwargs');
		const [hit] = await notes.searchNotes(site, 'needle');
		expect(hit.excerpt).toContain('**needle**');
		expect(hit.excerpt).toContain('f(\\*\\*kwargs)');
		expect(hit.excerpt.replaceAll('**needle**', '').replaceAll('\\*', '')).not.toContain('*');
	});

	it('fills the plain text of older notes in the background, and stops when none is left', async () => {
		await freshFill();
		const otherId = await createUser();
		const mine = ['Old 1.md', 'Old 2.md'];
		for (const path of mine) await notes.writeNote(site, path, `# ${path}\n\n**old** text`);
		await notes.writeNote(siteScope(otherId), 'Theirs.md', 'their *text*');
		await parsed(...mine);
		await vi.waitFor(async () => expect((await row('Theirs.md', otherId)).pending).toBe(false));
		for (const path of mine) await withoutPlainText(path);
		await withoutPlainText('Theirs.md', otherId);
		const before = await row('Old 1.md');
		const run = vi.spyOn(workerPool(), 'run');
		// The pass reaches the end of the table with none left, and records it.
		expect(await fillStoredValues({ budgetMs: 60_000 })).toEqual({
			filled: 3,
			cut: 0,
			done: true
		});
		expect(run).toHaveBeenCalledTimes(3);
		for (const [job, , options] of run.mock.calls) {
			expect(job).toMatchObject({ kind: 'analyze', plainText: true });
			expect(options).toMatchObject({ priority: 'background' });
			// For the background job's key and the note's last writer, and naming the note.
			expect(options?.owner).toHaveLength(2);
			expect(options?.note).toEqual(expect.any(String));
		}
		// The first note of each owner comes before the second note of any.
		const owners = run.mock.calls.map(([job]) => (job.kind === 'analyze' ? job.path : ''));
		expect(owners.slice(0, 2)).toContain('Theirs.md');
		// Only the plain text changes: not pending, the same version and time.
		const after = await row('Old 1.md');
		expect(after).toMatchObject({
			plain: plainText(after.content),
			pending: false,
			version: before.version,
			updatedAt: before.updatedAt
		});
		expect((await row('Theirs.md', otherId)).plain).toBe('their text');
		// No later pass reads the notes again.
		expect(await fillStoredValues()).toEqual({ filled: 0, cut: 0, done: true });
		const runs = await db
			.select({ id: operationRun.id })
			.from(operationRun)
			.where(eq(operationRun.kind, PLAIN_TEXT_RUN));
		expect(runs).toHaveLength(1);
		await withoutPlainText('Old 2.md');
		expect(await fillStoredValues()).toEqual({ filled: 0, cut: 0, done: true });
		// A new process reads the record and does not look either.
		resetFill();
		expect(await fillStoredValues()).toEqual({ filled: 0, cut: 0, done: true });
		expect((await row('Old 2.md')).plain).toBeNull();
		expect(run).toHaveBeenCalledTimes(3);
	}, 30_000);

	it('starts no parse past its budget, and reads the notes in batches', async () => {
		await freshFill();
		for (const name of ['1', '2', '3']) {
			await notes.writeNote(site, `N${name}.md`, `# ${name}`);
		}
		await parsed('N1.md', 'N2.md', 'N3.md');
		for (const name of ['1', '2', '3']) await withoutPlainText(`N${name}.md`);
		const pool = workerPool();
		const real = pool.run.bind(pool);
		const run = vi.spyOn(pool, 'run');
		expect(await fillStoredValues({ budgetMs: -1 })).toEqual({ filled: 0, cut: 0, done: false });
		expect(run).not.toHaveBeenCalled();
		// The budget runs out after the first parse: the clock jumps when it ends.
		let late = false;
		const clock = performance.now.bind(performance);
		vi.spyOn(performance, 'now').mockImplementation(() => clock() + (late ? 1e6 : 0));
		run.mockImplementation(async (...args: Parameters<typeof real>) => {
			const ran = await real(...args);
			late = true;
			return ran;
		});
		expect(await fillStoredValues({ budgetMs: 1000 })).toEqual({ filled: 1, cut: 0, done: false });
		late = false;
		// A new process, one note a batch: the pass reads the next batch after the last id it read,
		// to the end of the table.
		resetFill();
		run.mockClear();
		run.mockImplementation((...args: Parameters<typeof real>) => real(...args));
		expect(await fillStoredValues({ budgetMs: 60_000, batch: 1 })).toEqual({
			filled: 2,
			cut: 0,
			done: true
		});
		expect(run).toHaveBeenCalledTimes(2);
	}, 30_000);

	it('stores the plain text of a finished parse only for the version it parsed', async () => {
		await freshFill();
		await notes.writeNote(site, 'Race.md', '# one');
		await parsed('Race.md');
		await withoutPlainText('Race.md');
		const pool = workerPool();
		const real = pool.run.bind(pool);
		vi.spyOn(pool, 'run').mockImplementation(async (...args: Parameters<typeof real>) => {
			const ran = await real(...args);
			// A write lands while the parse of the old version finishes.
			await db
				.update(note)
				.set({ version: sql`${note.version} + 1` })
				.where(and(eq(note.ownerId, userId), eq(note.path, 'Race.md')));
			return ran;
		});
		expect(await fillStoredValues({ budgetMs: 60_000 })).toEqual({
			filled: 0,
			cut: 0,
			done: false
		});
		expect((await row('Race.md')).plain).toBeNull();
	}, 30_000);

	it('clears the plain text in the database when a write that does not name it changes the content', async () => {
		await notes.writeNote(site, 'Trigger.md', 'alpha secret words');
		await parsed('Trigger.md');
		expect((await row('Trigger.md')).plain).toBe('alpha secret words');
		// What the previous release's write does: the content and the version, no plain text.
		await db.execute(
			sql`update note set content = 'alpha public words', version = version + 1 where owner_id = ${userId} and path = 'Trigger.md'`
		);
		expect((await row('Trigger.md')).plain).toBeNull();
		const [hit] = await notes.searchNotes(site, 'alpha');
		expect(hit.excerpt).toContain('**alpha** public words');
		expect(hit.excerpt).not.toContain('secret');
		// An update that leaves the content as it is keeps the plain text.
		await notes.writeNote(site, 'Trigger.md', 'beta text');
		await parsed('Trigger.md');
		await db.execute(
			sql`update note set content = content, version = version + 1 where owner_id = ${userId} and path = 'Trigger.md'`
		);
		expect((await row('Trigger.md')).plain).toBe('beta text');
		// The app's writes set the plain text themselves, and the trigger leaves what they set.
		await notes.createTemplateNotes(userId, [{ path: 'Shipped.md', content: '# Shipped\n\nbody' }]);
		expect((await row('Shipped.md')).plain).toBe('Shipped\nbody');
		await db
			.update(note)
			.set({ content: '# Shipped\n\nbody again', plainText: 'Shipped\nbody again' })
			.where(and(eq(note.ownerId, userId), eq(note.path, 'Shipped.md')));
		expect((await row('Shipped.md')).plain).toBe('Shipped\nbody again');
		await notes.editNote(site, 'Trigger.md', { operation: 'append', content: ' more' });
		await parsed('Trigger.md');
		expect((await row('Trigger.md')).plain).toBe('beta text\nmore');
	}, 30_000);

	it('counts a cut parse as a try without marking the note pending, and leaves it after 5', async () => {
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		await freshFill();
		await notes.writeNote(site, 'Slow.md', '# slow');
		await notes.writeNote(site, 'Changed.md', '# changed');
		await parsed('Slow.md', 'Changed.md');
		await withoutPlainText('Slow.md');
		const run = vi.spyOn(workerPool(), 'run').mockRejectedValue(new RenderTimeout('too slow'));
		expect(await fillStoredValues({ budgetMs: 60_000 })).toEqual({
			filled: 0,
			cut: 1,
			done: false
		});
		expect(await row('Slow.md')).toMatchObject({ plain: null, pending: false, attempts: 1 });
		expect(warn).toHaveBeenCalledWith(
			{ note: (await row('Slow.md')).id, reason: 'RenderTimeout', attempts: 1 },
			'note plain text or page metadata not filled'
		);
		// The note waits out a back-off as a pending note does: the next pass reads nothing and
		// does not record the end, while the note is waiting.
		const [{ retryAt }] = await db
			.select({ retryAt: note.metaRetryAt })
			.from(note)
			.where(eq(note.id, (await row('Slow.md')).id));
		expect(retryAt!.getTime() - Date.now()).toBeGreaterThan(REPARSE_BACKOFF_MS - 60_000);
		expect(retryAt!.getTime() - Date.now()).toBeLessThanOrEqual(REPARSE_BACKOFF_MS);
		run.mockClear();
		expect(await fillStoredValues({ budgetMs: 60_000 })).toEqual({
			filled: 0,
			cut: 0,
			done: false
		});
		expect(run).not.toHaveBeenCalled();
		expect(await runRecorded()).toBe(0);
		// A pool with no free worker ends the pass and counts no try.
		const due = new Date(retryAt!.getTime() + 1000);
		run.mockRejectedValue(new RenderBusy('busy'));
		expect(await fillStoredValues({ budgetMs: 60_000, now: due })).toEqual({
			filled: 0,
			cut: 0,
			done: false
		});
		expect(run).toHaveBeenCalledTimes(1);
		expect(await row('Slow.md')).toMatchObject({ attempts: 1 });
		// A note written while its parse ran keeps the plain text of its own write.
		await withoutPlainText('Changed.md');
		run.mockImplementation(async () => {
			await db
				.update(note)
				.set({ version: sql`${note.version} + 1` })
				.where(and(eq(note.ownerId, userId), eq(note.path, 'Changed.md')));
			throw new RenderTimeout('too slow');
		});
		await db
			.update(note)
			.set({ metaAttempts: REPARSE_MAX_ATTEMPTS })
			.where(and(eq(note.ownerId, userId), eq(note.path, 'Slow.md')));
		expect(await fillStoredValues({ budgetMs: 60_000 })).toEqual({
			filled: 0,
			cut: 0,
			done: false
		});
		expect(await row('Changed.md')).toMatchObject({ plain: null, attempts: 0 });
		run.mockRestore();
		await db
			.update(note)
			.set({ metaAttempts: REPARSE_MAX_ATTEMPTS })
			.where(and(eq(note.ownerId, userId), eq(note.path, 'Changed.md')));
		// After 5 cut parses a note waits for its next write, which stores its plain text.
		expect(await fillStoredValues({ budgetMs: 60_000 })).toEqual({ filled: 0, cut: 0, done: true });
		await notes.writeNote(site, 'Slow.md', '# slow again');
		await parsed('Slow.md');
		expect(await row('Slow.md')).toMatchObject({ plain: 'slow again', attempts: 0 });
	}, 30_000);

	it('stores nothing the database cannot hold from a parse in the fill', async () => {
		await freshFill();
		await notes.writeNote(site, 'Unstorable.md', '# text');
		await parsed('Unstorable.md');
		await withoutPlainText('Unstorable.md');
		parsesWithPlainText(`p${String.fromCharCode(0)}q${String.fromCharCode(0xd800)}`);
		expect(await fillStoredValues({ budgetMs: 60_000 })).toEqual({ filled: 1, cut: 0, done: true });
		expect((await row('Unstorable.md')).plain).toBe('p�q�');
	}, 30_000);

	it('goes on with the pass when one note cannot be stored', async () => {
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		await freshFill();
		const otherId = await createUser();
		await notes.writeNote(site, 'One.md', 'one');
		await notes.writeNote(siteScope(otherId), 'Two.md', 'two');
		await parsed('One.md');
		await vi.waitFor(async () => expect((await row('Two.md', otherId)).pending).toBe(false));
		await withoutPlainText('One.md');
		await withoutPlainText('Two.md', otherId);
		// The store of the first note fails, with the note's text in the error's parameters.
		vi.spyOn(db, 'update').mockImplementationOnce(() => {
			throw failedStore();
		});
		expect(await fillStoredValues({ budgetMs: 60_000 })).toEqual({
			filled: 1,
			cut: 1,
			done: false
		});
		// That note counts a try and waits out the back-off; the other has its plain text.
		const left = [await row('One.md'), await row('Two.md', otherId)];
		const failed = left.filter((found) => found.plain === null);
		expect(failed).toHaveLength(1);
		expect(failed[0]).toMatchObject({ pending: false, attempts: 1 });
		expect(left.filter((found) => found.plain !== null)).toHaveLength(1);
		expect(warn).toHaveBeenCalledWith(
			{ note: failed[0].id, err: expect.objectContaining({ code: '22P05' }) as unknown },
			'note plain text or page metadata could not be stored'
		);
		expect(written(warn)).not.toContain('SECRET');
		expect(await fillStoredValues({ budgetMs: 60_000 })).toEqual({
			filled: 0,
			cut: 0,
			done: false
		});
	}, 30_000);
});

describe('writes and the parse (decision 0138)', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('runs parallel edits of one note one after another, all of them', async () => {
		await notes.writeNote(site, 'P.md', '# Log\n');
		const appends = await Promise.all(
			Array.from({ length: 6 }, (_, i) =>
				notes.editNote(agent(), 'P.md', { operation: 'append', content: `line ${i}\n` })
			)
		);
		const byNumber = (a: number, b: number) => a - b;
		expect(appends.map((r) => r.version).sort(byNumber)).toEqual([2, 3, 4, 5, 6, 7]);
		const sections = await Promise.all(
			Array.from({ length: 6 }, (_, i) =>
				notes.editNote(agent(), 'P.md', {
					operation: 'append',
					section: 'Log',
					content: `entry ${i}`
				})
			)
		);
		expect(sections.map((r) => r.version).sort(byNumber)).toEqual([8, 9, 10, 11, 12, 13]);
		const text = (await notes.readNote(site, 'P.md')).content;
		for (let i = 0; i < 6; i++) {
			expect(text).toContain(`line ${i}\n`);
			expect(text).toContain(`entry ${i}`);
		}
		expect(await pendingOf('P.md')).toBe(false);
	}, 30_000);

	it('lets a section edit through while the same person appends to the note in a loop', async () => {
		const parts = Array.from(
			{ length: 2000 },
			(_, i) => `## Part ${i}\n\nThe words of part ${i}, with [[Link ${i}]] and #tag${i % 10}.\n`
		);
		await notes.writeNote(site, 'Big.md', `# Log\n\n${parts.join('\n')}`);
		let sectionDone = false;
		const section = notes
			.editNote(agent(), 'Big.md', {
				operation: 'append',
				section: 'Part 0',
				content: 'from the section edit'
			})
			.finally(() => (sectionDone = true));
		// The same person's plain appends, one after another, while the section edit runs.
		let appends = 0;
		while (!sectionDone && appends < 40) {
			await notes.editNote(agent(), 'Big.md', {
				operation: 'append',
				content: `\nline ${appends}`
			});
			appends++;
		}
		const done = await section;
		const text = (await notes.readNote(site, 'Big.md')).content;
		const at = text.indexOf('from the section edit');
		expect(at).toBeGreaterThan(text.indexOf('## Part 0'));
		expect(at).toBeLessThan(text.indexOf('## Part 1'));
		for (let i = 0; i < appends; i++) expect(text).toContain(`\nline ${i}`);
		expect(done.version).toBeGreaterThan(1);
		expect((await notes.readNote(site, 'Big.md')).version).toBe(appends + 2);
	}, 120_000);

	it('takes turns per note across people and across kinds of change', async () => {
		// A member of a team space acts on the owner's note as another person.
		const memberScope = agent({ actorId: await createUser() });
		await notes.writeNote(site, 'T.md', '# A\n\none\n');
		const changes = await Promise.all([
			notes.editNote(memberScope, 'T.md', { operation: 'append', section: 'A', content: 'x' }),
			notes.writeNote(site, 'T.md', '# A\n\ntwo\n'),
			notes.editNote(agent(), 'T.md', { operation: 'append', section: 'A', content: 'y' }),
			notes.editNote(site, 'T.md', { operation: 'append', content: 'z\n' })
		]);
		expect(changes.map((c) => c.version).sort((a, b) => a - b)).toEqual([2, 3, 4, 5]);
		const outcome = (p: Promise<unknown>) =>
			p.then(
				() => 'ok',
				(err: NoteError) => err.code
			);
		const moved = await Promise.all([
			outcome(notes.moveNote(site, 'T.md', 'U.md')),
			outcome(
				notes.editNote(memberScope, 'T.md', { operation: 'append', section: 'A', content: 'w' })
			)
		]);
		// The edit ran before the move, or found the note gone; never a conflict.
		expect(moved[0]).toBe('ok');
		expect(['ok', 'not_found']).toContain(moved[1]);
	}, 30_000);

	it('parses nothing for a write that is refused', async () => {
		await notes.writeNote(site, 'Locked.md', '# L');
		await notes.setNoteProtected(userId, 'Locked.md', true);
		const run = vi.spyOn(workerPool(), 'run');
		await expectNoteError(notes.writeNote(agent(), 'Locked.md', '# x'), 'read_only');
		await expectNoteError(
			notes.editNote(agent(), 'Locked.md', { operation: 'append', section: 'L', content: 'x' }),
			'read_only'
		);
		await expectNoteError(
			notes.editNote(agent(), 'Locked.md', { operation: 'append', content: 'x' }),
			'read_only'
		);
		await expectNoteError(
			notes.writeNote(site, 'Locked.md', '# x', { expectedVersion: 7 }),
			'conflict'
		);
		expect(run).not.toHaveBeenCalled();
	});

	it('creates starter notes without the workers', async () => {
		const run = vi.spyOn(workerPool(), 'run');
		const { created } = await notes.createTemplateNotes(userId, [
			{ path: 'Start.md', content: '---\ntags: [start]\n---\n# Start [[Next]]' }
		]);
		expect(created).toEqual(['Start.md']);
		expect(run).not.toHaveBeenCalled();
		const [row] = await db
			.select({ tags: note.tags, links: note.links, pending: note.metaPending })
			.from(note)
			.where(and(eq(note.ownerId, userId), eq(note.path, 'Start.md')));
		expect(row).toEqual({ tags: ['start'], links: ['Next'], pending: false });
	});
});

describe('the note size cap', () => {
	// Short distinct words: the text whose search index grows the most for its size.
	const words = (bytes: number) =>
		Array.from({ length: Math.ceil(bytes / 6) }, (_, i) => i.toString(36).padStart(5, '0'))
			.join(' ')
			.slice(0, bytes);

	it('takes a note right at the cap, search index included', async () => {
		const r = await notes.writeNote(agent(), 'big.md', words(MAX_NOTE_BYTES));
		expect(r.created).toBe(true);
		expect((await notes.searchNotes(site, '00001')).map((h) => h.path)).toEqual(['big.md']);
	});

	it('refuses more on every write path, with a plain error', async () => {
		const over = words(MAX_NOTE_BYTES + 1);
		await expectNoteError(notes.writeNote(agent(), 'new.md', over), 'too_large');
		await notes.writeNote(site, 'n.md', 'start');
		await expectNoteError(notes.writeNote(site, 'n.md', over), 'too_large');
		await expectNoteError(
			notes.editNote(agent(), 'n.md', { operation: 'append', content: over.slice(4) }),
			'too_large'
		);
		const err = await notes.writeNote(agent(), 'new.md', over).catch((e: NoteError) => e);
		expect((err as NoteError).message).toContain(`at most ${MAX_NOTE_KB} KB`);
		expect((await notes.readNote(site, 'n.md')).version).toBe(1);
	});

	it('counts bytes, not characters', async () => {
		const accents = 'é'.repeat(MAX_NOTE_BYTES / 2 + 1);
		await expectNoteError(notes.writeNote(site, 'pt.md', accents), 'too_large');
	});
});
