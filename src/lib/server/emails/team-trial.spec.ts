import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sentMails } from '../../../../tests/setup/mail';
import { createUser } from '../../../../tests/helpers/users';
import { createNote } from '../../../../tests/helpers/notebook';
import { db } from '#lib/server/db/index.ts';
import { emailLog, instance, team, teamInvitation, teamMember } from '#lib/server/db/schema.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import { createTeam } from '#lib/server/teams/teams.ts';
import { closeEndedTrials } from '#lib/server/teams/trial.ts';
import { setMarketingConsent } from './send';
import { parseFlowSettings } from './flows';
import { runTrialEmails, trialSchedule } from './team-trial';

const config: PlansConfig = {
	defaultPlan: 'free',
	plans: {
		free: {
			notes: null,
			notesPerAcceptedInvite: 0,
			notesMax: null,
			assistants: null,
			historyDays: null,
			sharedFolders: null,
			warnAtNotes: [],
			checkout: false
		},
		personal: {
			notes: null,
			notesPerAcceptedInvite: 0,
			notesMax: null,
			assistants: null,
			historyDays: null,
			sharedFolders: null,
			warnAtNotes: [],
			checkout: true
		}
	},
	teams: {
		memberPlan: 'personal',
		minSeats: 3,
		maxSeats: 20,
		trial: { days: 21, seats: 4 },
		checkout: true
	}
};

const HOUR = 3600_000;
const DAY = 24 * HOUR;

/** A trial team whose trial started `startedDaysAgo` days ago, with an admin and a member. */
async function trialTeam(startedDaysAgo: number, consent = true, lengthDays = 30) {
	const admin = await createUser('Admin');
	const member = await createUser('Member');
	if (consent) await setMarketingConsent(admin, true);
	const t = await createTeam({
		creatorId: admin,
		name: `Equipa ${Math.random().toString(36).slice(2, 7)}`,
		trial: true
	});
	await db
		.insert(teamMember)
		.values({ teamId: t.id, userId: member, role: 'member', mountName: 'E' });
	const start = new Date(Date.now() - startedDaysAgo * DAY - HOUR);
	await db
		.update(team)
		.set({ trialStartedAt: start, trialEndsAt: new Date(start.getTime() + lengthDays * DAY) })
		.where(eq(team.id, t.id));
	return { admin, member, teamId: t.id, ownerId: t.ownerUserId };
}

async function sent(userId: string): Promise<string[]> {
	const rows = await db
		.select({ id: emailLog.emailId })
		.from(emailLog)
		.where(eq(emailLog.userId, userId));
	return rows
		.map((r) => r.id)
		.filter((id) => id.startsWith('F'))
		.sort();
}

beforeEach(() => {
	sentMails.length = 0;
	setPlansConfigForTests(config);
});
afterEach(() => setPlansConfigForTests(undefined));

describe('team trial emails (flow F)', () => {
	it('gives the admin three steps on day 0, once', async () => {
		const { admin, member } = await trialTeam(0);
		await runTrialEmails(new Date());
		await runTrialEmails(new Date());
		expect(await sent(admin)).toEqual(['F0']);
		expect(await sent(member)).toEqual([]);
		const mail = sentMails.find((m) => m.to === `${admin}@example.test`)!;
		expect(mail.subject).toBe('A experiência de equipa começou: três passos');
		expect(mail.text).toContain('/settings/team');
	});

	it('on day 1 tells admins about pending invitations, only when there are some', async () => {
		const pending = await trialTeam(1, false);
		await db.insert(teamInvitation).values({ teamId: pending.teamId, email: 'x@example.test' });
		const none = await trialTeam(1, false);
		await runTrialEmails(new Date());
		// F0 and F1 are service emails: no consent needed. F0 is a day late, inside the window.
		expect(await sent(pending.admin)).toEqual(['F0', 'F1']);
		expect(await sent(pending.member)).toEqual([]);
		expect(await sent(none.admin)).toEqual(['F0']);
		const mail = sentMails.find(
			(m) => m.to === `${pending.admin}@example.test` && m.text.includes(': 1.')
		);
		expect(mail).toBeDefined();
	});

	it('sends the service emails (F0, F37) without consent and the marketing ones (F3, F7, F14) only with it', async () => {
		const quiet = await trialTeam(0, false);
		await runTrialEmails(new Date());
		expect(await sent(quiet.admin)).toEqual(['F0']);
		for (const day of [3, 7, 14]) {
			const t = await trialTeam(day, false);
			await runTrialEmails(new Date());
			expect(await sent(t.admin), `day ${day}`).toEqual([]);
		}
		const ended = await trialTeam(37, false);
		await runTrialEmails(new Date());
		expect(await sent(ended.admin)).toEqual(['F37']);
		expect(await sent(ended.member)).toEqual([]);
	});

	it('on day 3 suggests the team skill unless the team has one', async () => {
		const without = await trialTeam(3);
		const withSkill = await trialTeam(3);
		await createNote(withSkill.ownerId, 'Team/Skills/Tom.md', '# Tom');
		await runTrialEmails(new Date());
		expect(await sent(without.admin)).toEqual(['F3']);
		expect(await sent(withSkill.admin)).toEqual([]);
	});

	it('sums up the first two weeks for admins', async () => {
		const { admin } = await trialTeam(14);
		await runTrialEmails(new Date());
		expect(await sent(admin)).toEqual(['F14']);
		const mail = sentMails.find((m) => m.to === `${admin}@example.test`)!;
		expect(mail.text).toContain('Membros: 2.');
	});

	it('warns admins 7 days before the end, without needing consent', async () => {
		const { admin, member } = await trialTeam(23, false);
		await runTrialEmails(new Date());
		expect(await sent(admin)).toEqual(['F23']);
		expect(await sent(member)).toEqual([]);
	});

	it('tells every member when the trial ended, and the admins a week later', async () => {
		const t = await trialTeam(30, false);
		await runTrialEmails(new Date());
		expect(await sent(t.admin)).toEqual(['F30']);
		expect(await sent(t.member)).toEqual(['F30']);
		await setMarketingConsent(t.admin, true);
		await runTrialEmails(new Date(Date.now() + 7 * DAY));
		expect(await sent(t.admin)).toEqual(['F30', 'F37']);
		expect(await sent(t.member)).toEqual(['F30']);
	});

	it('for one person, only reaches the teams they administer, and only them', async () => {
		const mine = await trialTeam(0);
		const theirs = await trialTeam(0);
		await runTrialEmails(new Date(), mine.member);
		expect(await sent(mine.admin)).toEqual([]);
		await runTrialEmails(new Date(), mine.admin);
		expect(await sent(mine.admin)).toEqual(['F0']);
		expect(await sent(theirs.admin)).toEqual([]);

		const ended = await trialTeam(30, false);
		await runTrialEmails(new Date(), ended.admin);
		// F30 is for every member of the team, but a tick for one person reaches only that person.
		expect(await sent(ended.admin)).toEqual(['F30']);
		expect(await sent(ended.member)).toEqual([]);
	});

	it('for one person, only closes the ended trials of teams they administer', async () => {
		const mine = await trialTeam(31, false);
		const theirs = await trialTeam(31, false);
		expect(await closeEndedTrials(new Date(), undefined, mine.member)).toBe(0);
		expect(await closeEndedTrials(new Date(), undefined, mine.admin)).toBe(1);
		const stamp = async (teamId: string) =>
			(await db.select().from(team).where(eq(team.id, teamId)))[0].trialEndedAt;
		expect(await stamp(mine.teamId)).not.toBeNull();
		expect(await stamp(theirs.teamId)).toBeNull();
	});

	it('stops once the team is paid', async () => {
		const { admin, teamId } = await trialTeam(23, false);
		await db.update(team).set({ status: 'active', paidAt: new Date() }).where(eq(team.id, teamId));
		await runTrialEmails(new Date());
		expect(await sent(admin)).toEqual([]);
	});

	it('never goes to a team on a self-hosted install', async () => {
		setPlansConfigForTests(null);
		const admin = await createUser('Instance admin');
		await setMarketingConsent(admin, true);
		await db.insert(instance).values({ id: 1 }).onConflictDoNothing();
		await db.update(instance).set({ adminUserId: admin }).where(eq(instance.id, 1));
		const t = await createTeam({ creatorId: admin, name: 'Casa', trial: false, selfHosted: true });
		// Even with trial dates on the row, nothing goes without the hosted team plan.
		await db
			.update(team)
			.set({
				status: 'trial',
				trialStartedAt: new Date(),
				trialEndsAt: new Date(Date.now() + 30 * DAY)
			})
			.where(and(eq(team.id, t.id)));
		expect(await runTrialEmails(new Date())).toBe(0);
		expect(await sent(admin)).toEqual([]);
	});
});

describe('the schedule of flow F follows the trial length', () => {
	const start = new Date('2026-01-01T00:00:00Z');
	const delays = parseFlowSettings({}).delayHours;
	const scheduleFor = (days: number) =>
		trialSchedule(start, new Date(start.getTime() + days * DAY), delays);
	const hoursFromStart = (due: Date) => (due.getTime() - start.getTime()) / HOUR;

	it('keeps the days it was written for at 30 days', () => {
		const days = Object.fromEntries(scheduleFor(30).map((e) => [e.id, hoursFromStart(e.due) / 24]));
		expect(days).toEqual({
			F0: 0,
			F1: 1,
			F3: 3,
			F7: 7,
			F14: 14,
			F23: 23,
			F28: 28,
			F30: 30,
			F37: 37
		});
	});

	it.each([1, 3, 7, 14, 21, 29, 30, 45, 90])(
		'at %i days sends every email once, in order, the ones inside the trial before its end',
		(length) => {
			const schedule = scheduleFor(length);
			const end = length * 24;
			const hours = schedule.map((e) => hoursFromStart(e.due));
			for (let i = 1; i < hours.length; i++)
				expect(hours[i], schedule[i].id).toBeGreaterThan(hours[i - 1]);
			for (const e of schedule.slice(0, 7)) {
				expect(hoursFromStart(e.due), e.id).toBeLessThan(end);
				expect(hoursFromStart(e.due), e.id).toBeGreaterThanOrEqual(0);
			}
			expect(hoursFromStart(schedule[7].due)).toBe(end);
			expect(hoursFromStart(schedule[8].due)).toBe(end + 168);
		}
	);

	it('keeps the days of the end and of the start in a longer trial', () => {
		const days = Object.fromEntries(scheduleFor(45).map((e) => [e.id, hoursFromStart(e.due) / 24]));
		expect(days).toMatchObject({ F7: 7, F14: 14, F23: 38, F28: 43, F30: 45, F37: 52 });
	});

	it('scales the emails inside a shorter trial and leaves the ones after it', () => {
		const days = Object.fromEntries(scheduleFor(15).map((e) => [e.id, hoursFromStart(e.due) / 24]));
		expect(days).toMatchObject({ F0: 0, F1: 0.5, F3: 1.5, F7: 3.5, F14: 7, F30: 15, F37: 22 });
		expect(days.F23).toBeCloseTo(11.5);
		expect(days.F28).toBeCloseTo(14);
	});

	it('goes at the scaled points for a 14-day trial, and the F23 subject says the days left', async () => {
		// 14 days: F23 is due 3.27 days before the end, at day 10.73.
		const early = await trialTeam(7, false, 14);
		await runTrialEmails(new Date());
		expect(await sent(early.admin)).toEqual([]);
		const late = await trialTeam(11, false, 14);
		await runTrialEmails(new Date());
		expect(await sent(late.admin)).toEqual(['F23']);
		const mail = sentMails.find((m) => m.to === `${late.admin}@example.test`)!;
		expect(mail.subject).toMatch(/^Faltam 3 dias/);
	});
});
