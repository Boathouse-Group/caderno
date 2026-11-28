/**
 * Flow F: the emails around a team's trial (its length is `teams.trial.days`), read from
 * `team.trial_started_at` and `trial_ends_at`. The delays are written for a 30-day trial; a shorter trial
 * scales the ones inside it by its length (`trialDue`). The day-0 invitation is the team invitation email of the teams module.
 * Every email stops once the team is paid (`status` is no longer `trial`).
 */
import { and, count, eq, gte, isNotNull, like, or, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { note, team, teamEvent, teamInvitation, teamMember } from '#lib/server/db/schema.ts';
import { plansConfig } from '#lib/server/plans/config.ts';
import { administeredBy } from '#lib/server/teams/trial.ts';
import { flowSettings, HOUR_MS, inWindow, LATE_HOURS, type EmailId } from './flows';
import { formatDate, sendFlowEmail, type Params } from './send';

type Team = typeof team.$inferSelect;

interface TrialEmail {
	id: EmailId;
	/** The delay counts from the start, back from the end, or on from the end. */
	from: 'start' | 'before-end' | 'after-end';
	to: 'admins' | 'members';
	/** Extra values for the text, or null when the email should not go (its stop condition). */
	check?: (t: Team) => Promise<Params | null>;
}

const SKILL_PATH = '(^|/)Skills/[^/]+$';

async function teamSkills(t: Team): Promise<number> {
	const [row] = await db
		.select({ n: count() })
		.from(note)
		.where(
			and(
				eq(note.ownerId, t.ownerUserId),
				sql`${note.deletedAt} is null`,
				sql`${note.path} ~ ${SKILL_PATH}`
			)
		);
	return row.n;
}

const EMAILS: TrialEmail[] = [
	{ id: 'F0', from: 'start', to: 'admins' },
	{
		id: 'F1',
		from: 'start',
		to: 'admins',
		check: async (t) => {
			const [row] = await db
				.select({ n: count() })
				.from(teamInvitation)
				.where(eq(teamInvitation.teamId, t.id));
			return row.n > 0 ? { count: row.n } : null;
		}
	},
	{
		id: 'F3',
		from: 'start',
		to: 'admins',
		check: async (t) => ((await teamSkills(t)) ? null : {})
	},
	{ id: 'F7', from: 'start', to: 'admins' },
	{
		id: 'F14',
		from: 'start',
		to: 'admins',
		check: async (t) => {
			const [[members], [changes], skills] = await Promise.all([
				db.select({ n: count() }).from(teamMember).where(eq(teamMember.teamId, t.id)),
				db
					.select({ n: count() })
					.from(teamEvent)
					.where(
						and(
							eq(teamEvent.teamId, t.id),
							gte(teamEvent.at, t.trialStartedAt!),
							or(like(teamEvent.kind, 'note\\_%'), like(teamEvent.kind, 'skill\\_%'))
						)
					),
				teamSkills(t)
			]);
			return { members: members.n, changes: changes.n, skills };
		}
	},
	{ id: 'F23', from: 'before-end', to: 'admins' },
	{ id: 'F28', from: 'before-end', to: 'admins' },
	{ id: 'F30', from: 'after-end', to: 'members' },
	{ id: 'F37', from: 'after-end', to: 'admins' }
];

/** The trial length, in hours, that the delays of flow F are written for. */
export const REFERENCE_TRIAL_HOURS = 30 * 24;

/**
 * How much of its delay an email keeps in a trial of this length: all of it from the reference
 * length up, and in proportion below it, so the emails inside a shorter trial keep their order
 * and all fall before its end.
 */
export function trialScale(start: Date, end: Date): number {
	const hours = (end.getTime() - start.getTime()) / HOUR_MS;
	return Math.min(1, Math.max(0, hours) / REFERENCE_TRIAL_HOURS);
}

/** When an email of flow F is due, and how many whole days (at least one) it sits from the end. */
export function trialDue(
	from: TrialEmail['from'],
	delayHours: number,
	start: Date,
	end: Date
): { due: Date; daysLeft: number } {
	if (from === 'after-end') {
		return { due: new Date(end.getTime() + delayHours * HOUR_MS), daysLeft: 0 };
	}
	const hours = delayHours * trialScale(start, end);
	if (from === 'start') {
		return { due: new Date(start.getTime() + hours * HOUR_MS), daysLeft: 0 };
	}
	return {
		due: new Date(end.getTime() - hours * HOUR_MS),
		daysLeft: Math.max(1, Math.round(hours / 24))
	};
}

/** When each email of flow F is due for a trial from `start` to `end`, in the order of the flow. */
export function trialSchedule(
	start: Date,
	end: Date,
	delayHours: (id: EmailId) => number
): { id: EmailId; due: Date }[] {
	return EMAILS.map((e) => ({
		id: e.id,
		due: trialDue(e.from, delayHours(e.id), start, end).due
	}));
}

/** With `userId`, only the teams that person administers, and only that person gets the emails. */
export async function runTrialEmails(now: Date, userId?: string): Promise<number> {
	// Only the hosted service has trials; a self-hosted team never gets these emails.
	if (!plansConfig()?.teams) return 0;
	const s = flowSettings();
	const emails = EMAILS.filter((e) => s.enabled(e.id));
	if (emails.length === 0) return 0;
	const longestAfterEnd = Math.max(
		0,
		...emails.filter((e) => e.from === 'after-end').map((e) => s.delayHours(e.id))
	);
	const teams = await db
		.select()
		.from(team)
		.where(
			and(
				eq(team.status, 'trial'),
				isNotNull(team.trialStartedAt),
				gte(team.trialEndsAt, new Date(now.getTime() - (longestAfterEnd + LATE_HOURS) * HOUR_MS)),
				userId ? administeredBy(userId) : undefined
			)
		);

	let sent = 0;
	for (const t of teams) {
		const running = now.getTime() < t.trialEndsAt!.getTime();
		for (const email of emails) {
			const { due, daysLeft } = trialDue(
				email.from,
				s.delayHours(email.id),
				t.trialStartedAt!,
				t.trialEndsAt!
			);
			// Emails during the trial stop at its end; the ones after it wait for it.
			if (running !== (email.from !== 'after-end')) continue;
			if (!inWindow(now, due)) continue;
			const extra = email.check ? await email.check(t) : {};
			if (!extra) continue;
			const people = await db
				.select({ userId: teamMember.userId })
				.from(teamMember)
				.where(
					and(
						eq(teamMember.teamId, t.id),
						email.to === 'admins' ? eq(teamMember.role, 'admin') : undefined,
						userId ? eq(teamMember.userId, userId) : undefined
					)
				);
			for (const p of people) {
				const ok = await sendFlowEmail(p.userId, email.id, {
					key: `${email.id}:${t.id}`,
					params: (locale) => ({
						team: t.name,
						date: formatDate(t.trialEndsAt!, locale),
						days: daysLeft,
						...extra
					})
				});
				if (ok) sent++;
			}
		}
	}
	return sent;
}
