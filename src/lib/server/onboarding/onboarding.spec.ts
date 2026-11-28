import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { userMilestone } from '#lib/server/db/schema.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { listNotes } from '#lib/server/notes/service.ts';
import { countNotes } from '#lib/server/plans/plans.ts';
import {
	getMilestones,
	markActivatedIfAgentNote,
	markFirstAgentNote,
	markFirstCall,
	markHabitIfLaterRead
} from './milestones';
import { applyTemplate, templateNotes } from './templates';

let userId: string;
beforeEach(async () => {
	userId = await createUser();
});

describe('milestones', () => {
	it('records each first moment once, and activation only for the assistant note', async () => {
		expect(await markFirstCall(userId)).toBe(true);
		expect(await markFirstCall(userId)).toBe(false);
		await markFirstAgentNote(userId, 'Ideias/a.md');
		await markFirstAgentNote(userId, 'Ideias/b.md');
		expect((await getMilestones(userId))?.firstAgentNotePath).toBe('Ideias/a.md');
		expect(await markActivatedIfAgentNote(userId, 'other.md')).toBe(false);
		expect(await markActivatedIfAgentNote(userId, 'Ideias/a.md')).toBe(true);
	});

	it('sees a habit only when the assistant reads on a later day than its first note', async () => {
		await markFirstAgentNote(userId, 'a.md');
		expect(await markHabitIfLaterRead(userId)).toBe(false);
		await db
			.update(userMilestone)
			.set({ firstAgentNoteAt: new Date(Date.now() - 2 * 24 * 3600 * 1000) })
			.where(eq(userMilestone.userId, userId));
		expect(await markHabitIfLaterRead(userId)).toBe(true);
	});
});

describe('templates', () => {
	it('ship in both languages, with an index note and rules', () => {
		for (const name of ['personal-project', 'llm-wiki'] as const) {
			for (const locale of ['en', 'pt-pt']) {
				const paths = templateNotes(name, locale).map((n) => n.path);
				expect(paths.some((p) => p.includes('/Skills/'))).toBe(true);
				expect(paths.length).toBeGreaterThan(2);
			}
		}
		expect(templateNotes('personal-project', 'pt-pt').map((n) => n.path)).toContain(
			'O meu projeto/O meu projeto.md'
		);
	});

	it('adds notes that never count toward the plan and keeps existing ones', async () => {
		const { created } = await applyTemplate(userId, 'llm-wiki', 'en');
		expect(created).toContain('Wiki/index.md');
		expect(await countNotes(userId)).toBe(0);
		expect(await applyTemplate(userId, 'llm-wiki', 'en')).toEqual({
			created: [],
			storageFull: false
		});
		expect((await listNotes(siteScope(userId))).length).toBe(created.length);
		expect((await getMilestones(userId))?.templateUsed).toBe('llm-wiki');
	});
});
