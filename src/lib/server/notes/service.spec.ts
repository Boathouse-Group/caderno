import { beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { MAX_NOTE_BYTES, MAX_NOTE_KB } from '#lib/notes/limits.ts';
import { NoteError, siteScope, type Scope } from './scope';
import * as notes from './service';

let userId: string;
let site: Scope;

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
		const appended = notes.applyEdit(base, { operation: 'append', section: 'A', content: 'more' });
		expect(appended).toBe('---\ntitle: X\n---\n# X\n\n## A\n\nalpha\nmore\n\n## B\n\nbeta\n');
		const replaced = notes.applyEdit(base, {
			operation: 'replace',
			section: 'B',
			content: 'new body'
		});
		expect(replaced).toBe('---\ntitle: X\n---\n# X\n\n## A\n\nalpha\n\n## B\nnew body\n');
		const prepended = notes.applyEdit(base, {
			operation: 'prepend',
			section: 'B',
			content: 'first'
		});
		expect(prepended).toContain('## B\nfirst\n\nbeta');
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
		for (const [input, expected] of cases) {
			const what = `${input.operation}${input.oldText ? ' with old_text' : ''}`;
			expect(() => notes.applyEdit(log, { ...input, section: 'Detalhe' }), what).toThrow(several);
			expect(notes.applyEdit(log, { ...input, section: '2026-11-29 > Detalhe' }), what).toBe(
				expected
			);
		}
		expect(
			notes.applyEdit(log, {
				operation: 'replace',
				oldText: 'text',
				content: 'note',
				section: '2026-11-28 > Detalhe'
			})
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
