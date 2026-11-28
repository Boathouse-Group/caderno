import { and, eq, isNull, lte, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { team, teamMember } from '#lib/server/db/schema.ts';
import { recordTeamEvent } from './audit';

/** The teams of which the person is an admin. */
export const administeredBy = (userId: string) =>
	sql`exists (select 1 from ${teamMember} m where m.team_id = ${team.id} and m.user_id = ${userId} and m.role = 'admin')`;

/**
 * Marks trials that ended without payment and records it in their audit log, once each.
 * The read-only state itself follows from `trialEndsAt`; this gives the moment a time
 * stamp that the trial emails (flow F) can read. Runs on every email tick and on reads.
 * The stamp and its event are one transaction: a failure leaves the trial to be closed again.
 * With `teamId` it closes that team only; with `adminId`, only teams that person administers.
 */
export async function closeEndedTrials(
	now = new Date(),
	teamId?: string,
	adminId?: string
): Promise<number> {
	return db.transaction(async (tx) => {
		const ended = await tx
			.update(team)
			.set({ trialEndedAt: now, updatedAt: now })
			.where(
				and(
					eq(team.status, 'trial'),
					lte(team.trialEndsAt, now),
					isNull(team.trialEndedAt),
					teamId ? eq(team.id, teamId) : undefined,
					adminId ? administeredBy(adminId) : undefined
				)
			)
			.returning({ id: team.id });
		for (const t of ended) {
			await recordTeamEvent({ teamId: t.id, kind: 'trial_ended', actorId: null }, tx);
		}
		return ended.length;
	});
}
