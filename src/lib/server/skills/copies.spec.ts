import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { logger } from '#lib/server/logger.ts';
import { operationRun, userSuspension } from '#lib/server/db/schema.ts';
import { NoteError, siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as notes from '#lib/server/notes/service.ts';
import { listTrash } from '#lib/server/notes/history.ts';
import { returnUnchangedCopies, returnUnchangedCopiesOnce, UNCHANGED_COPIES_RUN } from './copies';
import {
	baseCopyContent,
	baseCopyPath,
	baseSkills,
	comparableText,
	earlierDefaultHash,
	getSkill,
	sameAsDefault
} from './skills';

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/** `save-session-decisions` as it shipped before its current version. */
const OLDER_SAVE_SESSION = `---
name: save-session-decisions
description: What to do when the person asks to save a long conversation, or when a long working session ends. Saves decisions, open questions and next steps so the next conversation can pick up.
---

# Saving the decisions of a session

Use this when the person says "save this", "write down what we decided", "guarda isto no caderno", or when a long session is clearly ending.

1. Find the right folder with \`start_session\` (or the folder you already work in). Ask only if it is truly unclear.
2. Decide where each piece goes:
   - A decision about an existing topic goes into that topic's note, in its decisions section, with \`edit_note\` (\`section\`).
   - A new topic gets a new note following the note conventions.
3. For each decision write: what was decided, why, the options rejected and why, and today's date.
4. Add a short "Open questions" list and a "Next steps" list with owners when known.
5. Update the folder's index note so the new or changed notes are listed.
6. Tell the person in one or two sentences what you saved and where (folder and note names), so they can open it in the browser.

Keep the person's words for names and terms. Do not invent facts that were not said in the conversation; mark guesses as questions.
`;
const OLDER_VERSION = '3713cac40af0';

/** A copy of an older shipped file, made as "Edit" made them. */
function olderCopy(): string {
	return OLDER_SAVE_SESSION.replace(/\n---\n/, `\ndefault-version: "${OLDER_VERSION}"\n---\n`);
}

let userId: string;
let site: Scope;

beforeEach(async () => {
	userId = await createUser();
	site = siteScope(userId);
});

describe('a copy with no change', () => {
	it('holds the comparable text of earlier shipped files, and sees a fresh copy as unchanged', () => {
		expect(sha256(OLDER_SAVE_SESSION).slice(0, 12)).toBe(OLDER_VERSION);
		expect(earlierDefaultHash('save-session-decisions', OLDER_VERSION)).toBe(
			sha256(comparableText(OLDER_SAVE_SESSION))
		);
		expect(earlierDefaultHash('note-conventions', OLDER_VERSION)).toBeNull();
		for (const skill of baseSkills) {
			const copy = baseCopyContent(skill.name)!;
			// A file changed after the table was made has no entry, and needs none.
			const known = earlierDefaultHash(skill.name, skill.defaultVersion!);
			if (known) {
				expect(known).toBe(sha256(comparableText(copy.replace(/default-version: .*\n/, ''))));
			}
			expect(sameAsDefault(skill.name, copy)).toBe(true);
		}
	});

	it('ignores line endings and trailing whitespace, and nothing else', () => {
		const copy = baseCopyContent('note-conventions')!;
		expect(sameAsDefault('note-conventions', copy.replace(/\n/g, '\r\n'))).toBe(true);
		expect(sameAsDefault('note-conventions', copy.replace(/\n/g, '  \n') + '\n\n')).toBe(true);
		expect(sameAsDefault('note-conventions', copy.replace(/default-version: .*\n/, ''))).toBe(true);
		expect(sameAsDefault('note-conventions', copy.replace('# Note', '#  Note'))).toBe(false);
		expect(sameAsDefault('note-conventions', `${copy}\nWrite dates in full.\n`)).toBe(false);
		expect(sameAsDefault('note-conventions', copy.replace(/^---\n/, '---\ntags: [x]\n'))).toBe(
			false
		);
		expect(sameAsDefault('using-the-notebook', copy)).toBe(false);
		expect(sameAsDefault('nope', copy)).toBe(false);
	});

	it('matches an older default only under its own version', () => {
		expect(sameAsDefault('save-session-decisions', olderCopy())).toBe(true);
		const otherVersion = olderCopy().replace(OLDER_VERSION, '000000000000');
		expect(sameAsDefault('save-session-decisions', otherVersion)).toBe(false);
	});
});

describe('returning unchanged copies to the built-in skill', () => {
	it('bins a copy with no change, keeps a changed one, and bins an unchanged older default', async () => {
		const other = await createUser();
		const unchanged = baseCopyContent('note-conventions')!.replace(/\n/g, '\r\n');
		const changed = `${baseCopyContent('using-the-notebook')!}\nWrite dates in full.\n`;
		await notes.writeNote(site, baseCopyPath('note-conventions'), unchanged);
		await notes.writeNote(site, baseCopyPath('using-the-notebook'), changed);
		await notes.writeNote(site, baseCopyPath('save-session-decisions'), olderCopy());
		// A note with a built-in skill's text but no default-version was written by hand.
		await notes.writeNote(
			site,
			baseCopyPath('welcome-interview'),
			baseCopyContent('welcome-interview')!.replace(/default-version: .*\n/, '')
		);
		// Only `Skills/<name>.md` is a copy.
		await notes.writeNote(site, 'Work/Skills/note-conventions.md', unchanged);
		await notes.writeNote(siteScope(other), baseCopyPath('note-conventions'), unchanged);

		expect(await returnUnchangedCopies([userId])).toBe(2);

		expect((await getSkill(site, 'note-conventions')).source).toBe('base');
		expect((await getSkill(site, 'save-session-decisions')).source).toBe('base');
		const kept = await getSkill(site, 'using-the-notebook');
		expect([kept.source, kept.path]).toEqual(['own', 'Skills/using-the-notebook.md']);
		expect((await notes.readNote(site, 'Skills/using-the-notebook.md')).content).toBe(changed);
		expect((await getSkill(site, 'welcome-interview')).source).toBe('own');
		expect((await notes.readNote(site, 'Work/Skills/note-conventions.md')).content).toBe(unchanged);
		expect((await getSkill(siteScope(other), 'note-conventions')).source).toBe('own');

		// In the recycle bin, as "Back to the default" leaves them.
		const trash = (await listTrash(userId)).map((t) => t.path).sort();
		expect(trash).toEqual(['Skills/note-conventions.md', 'Skills/save-session-decisions.md']);

		// Running again changes nothing.
		expect(await returnUnchangedCopies([userId])).toBe(0);
	});

	it('logs each copy it bins, by owner and path, without its text', async () => {
		const info = vi.spyOn(logger, 'info').mockImplementation(() => undefined);
		try {
			const copy = baseCopyContent('note-conventions')!;
			await notes.writeNote(site, baseCopyPath('note-conventions'), copy);
			await notes.writeNote(site, baseCopyPath('save-session-decisions'), olderCopy());
			expect(await returnUnchangedCopies([userId])).toBe(2);
			const logged = info.mock.calls
				.filter(([, msg]) => msg === 'unchanged copy of a built-in skill sent to the bin')
				.map(([fields]) => fields);
			expect(logged).toHaveLength(2);
			expect(logged).toEqual(
				expect.arrayContaining([
					{ ownerId: userId, path: 'Skills/note-conventions.md' },
					{ ownerId: userId, path: 'Skills/save-session-decisions.md' }
				])
			);
		} finally {
			info.mockRestore();
		}
	});

	it('runs once per installation', async () => {
		const copy = baseCopyContent('note-conventions')!;
		await notes.writeNote(site, baseCopyPath('note-conventions'), copy);
		await db.delete(operationRun).where(eq(operationRun.kind, UNCHANGED_COPIES_RUN));

		expect(await returnUnchangedCopiesOnce([userId])).toBe(1);
		await notes.writeNote(site, baseCopyPath('note-conventions'), copy);
		expect(await returnUnchangedCopiesOnce([userId])).toBeNull();
		expect((await getSkill(site, 'note-conventions')).source).toBe('own');
	});

	it('does not record the run when a copy was left because its note was busy', async () => {
		const copy = baseCopyContent('note-conventions')!;
		await notes.writeNote(site, baseCopyPath('note-conventions'), copy);
		await db.delete(operationRun).where(eq(operationRun.kind, UNCHANGED_COPIES_RUN));
		const real = notes.deleteNote;
		const busy = vi
			.spyOn(notes, 'deleteNote')
			.mockRejectedValue(new NoteError('busy', 'The note is busy'));

		expect(await returnUnchangedCopiesOnce([userId])).toBe(0);
		const runs = () =>
			db.select().from(operationRun).where(eq(operationRun.kind, UNCHANGED_COPIES_RUN));
		expect(await runs()).toHaveLength(0);

		// The next start sends the copy back and records the run.
		busy.mockImplementation(real);
		expect(await returnUnchangedCopiesOnce([userId])).toBe(1);
		expect(await runs()).toHaveLength(1);
		busy.mockRestore();
	});

	it('does not record the run when it left the copy of a suspended account', async () => {
		const ana = await createUser('Ana');
		for (const id of [userId, ana]) {
			const copy = baseCopyContent('note-conventions')!;
			await notes.writeNote(siteScope(id), baseCopyPath('note-conventions'), copy);
		}
		await db.insert(userSuspension).values({ userId: ana });
		await db.delete(operationRun).where(eq(operationRun.kind, UNCHANGED_COPIES_RUN));

		expect(await returnUnchangedCopiesOnce([userId, ana])).toBe(1);
		const runs = () =>
			db.select().from(operationRun).where(eq(operationRun.kind, UNCHANGED_COPIES_RUN));
		expect(await runs()).toHaveLength(0);
		expect(await listTrash(ana)).toEqual([]);

		// The first start after the account is active again sends the copy back and records the run.
		await db.delete(userSuspension).where(eq(userSuspension.userId, ana));
		expect(await returnUnchangedCopiesOnce([userId, ana])).toBe(1);
		expect(await runs()).toHaveLength(1);
		expect(await listTrash(ana)).toHaveLength(1);
	});
});
