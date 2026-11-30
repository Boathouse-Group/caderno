import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { userMilestone } from '#lib/server/db/schema.ts';

export type Milestones = typeof userMilestone.$inferSelect;

/** Sets a milestone once: the first time wins, later calls change nothing. */
async function markOnce(
	userId: string,
	column: keyof Omit<Milestones, 'userId'>,
	values: Partial<Milestones>
): Promise<boolean> {
	await db.insert(userMilestone).values({ userId }).onConflictDoNothing();
	const rows = await db
		.update(userMilestone)
		.set(values)
		.where(and(eq(userMilestone.userId, userId), isNull(userMilestone[column])))
		.returning({ id: userMilestone.userId });
	return rows.length > 0;
}

export async function getMilestones(userId: string): Promise<Milestones | null> {
	const [row] = await db.select().from(userMilestone).where(eq(userMilestone.userId, userId));
	return row ?? null;
}

export function markFirstSignIn(userId: string): Promise<boolean> {
	return markOnce(userId, 'firstSignInAt', { firstSignInAt: new Date() });
}

export function markFirstCall(userId: string): Promise<boolean> {
	return markOnce(userId, 'firstCallAt', { firstCallAt: new Date() });
}

export function markFirstAgentNote(userId: string, path: string): Promise<boolean> {
	return markOnce(userId, 'firstAgentNoteAt', {
		firstAgentNoteAt: new Date(),
		firstAgentNotePath: path
	});
}

export function markTemplateUsed(userId: string, template: string): Promise<boolean> {
	return markOnce(userId, 'templateUsed', { templateUsed: template });
}

/** True only for the first call: the Demo folder is made once per account. */
export function markDemoCreated(userId: string): Promise<boolean> {
	return markOnce(userId, 'demoCreatedAt', { demoCreatedAt: new Date() });
}

/** At sign-up: the email tick sends the welcome email (A1) from now on, once. */
export function markWelcomeDue(userId: string): Promise<boolean> {
	return markOnce(userId, 'welcomeDueAt', { welcomeDueAt: new Date() });
}

/** The person opened a note their assistant wrote: the notebook is shared for real. */
export async function markActivatedIfAgentNote(userId: string, path: string): Promise<boolean> {
	const m = await getMilestones(userId);
	if (!m?.firstAgentNoteAt || m.activatedAt || m.firstAgentNotePath !== path) return false;
	return markOnce(userId, 'activatedAt', { activatedAt: new Date() });
}

/** The assistant reads the notebook on a later (UTC) day than its first note: a habit. */
export async function markHabitIfLaterRead(userId: string): Promise<boolean> {
	const laterDay: SQL = sql`(now() at time zone 'utc')::date > (${userMilestone.firstAgentNoteAt} at time zone 'utc')::date`;
	const rows = await db
		.update(userMilestone)
		.set({ habitAt: new Date() })
		.where(
			and(
				eq(userMilestone.userId, userId),
				isNull(userMilestone.habitAt),
				sql`${userMilestone.firstAgentNoteAt} is not null`,
				laterDay
			)
		)
		.returning({ id: userMilestone.userId });
	return rows.length > 0;
}
