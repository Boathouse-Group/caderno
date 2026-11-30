import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sentMails } from '../../../../tests/setup/mail';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { emailLog, subscription, team, user } from '#lib/server/db/schema.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import { getPlan } from '#lib/server/plans/plans.ts';
import { setPricingConfigForTests } from '#lib/server/site/pricing.ts';
import { listMounts } from '#lib/server/sharing/sharing.ts';
import { listTeamEvents } from '#lib/server/teams/audit.ts';
import {
	acceptInvitation,
	checkoutTeam,
	createTeam,
	inviteMember,
	retryTeamPayment,
	simulateTeamFailedPayment,
	teamFor,
	TeamError
} from '#lib/server/teams/teams.ts';
import { addMonths, getSubscription, runBillingTick } from './subscription';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const t0 = new Date();
const later = (ms: number) => new Date(t0.getTime() + ms);

const unlimited = {
	notes: null,
	notesPerAcceptedInvite: 0,
	notesMax: null,
	assistants: null,
	historyDays: null,
	sharedFolders: null,
	warnAtNotes: []
};
const config: PlansConfig = {
	defaultPlan: 'free',
	plans: {
		free: { ...unlimited, notes: 50, checkout: false },
		personal: { ...unlimited, checkout: true }
	},
	teams: {
		memberPlan: 'personal',
		minSeats: 3,
		maxSeats: 20,
		trial: { days: 21, seats: 4 },
		checkout: true
	}
};

const billing = { name: 'Acme Lda', country: 'PT' };

beforeEach(() => {
	sentMails.length = 0;
	setPlansConfigForTests(config);
	// Whatever PRICING_CONFIG the environment has, these tests start without amounts.
	setPricingConfigForTests(null);
});
afterEach(() => {
	setPlansConfigForTests(undefined);
	setPricingConfigForTests(undefined);
});

async function emailOf(id: string): Promise<string> {
	return (await db.select({ e: user.email }).from(user).where(eq(user.id, id)))[0].e;
}

/** A paid team with an admin and one member who accepted the invitation. */
async function paidTeam(interval: 'month' | 'year' = 'month') {
	const admin = await createUser('Admin');
	const created = await createTeam({
		creatorId: admin,
		name: `Equipa ${Math.random().toString(36).slice(2, 7)}`,
		trial: false,
		seats: 5,
		billing: { ...billing, interval }
	});
	const member = await createUser('Member');
	const { invitation } = await inviteMember(admin, await emailOf(member));
	await acceptInvitation(member, invitation.id);
	const view = (await teamFor(member))!;
	return {
		admin,
		member,
		teamId: created.id,
		ownerId: created.ownerUserId,
		/** The space as the member sees it. */
		mount: `@${view.mount}`
	};
}

async function sent(userId: string): Promise<string[]> {
	const rows = await db
		.select({ id: emailLog.emailId })
		.from(emailLog)
		.where(eq(emailLog.userId, userId));
	return rows.map((r) => r.id).sort();
}

async function kinds(teamId: string): Promise<string[]> {
	return (await listTeamEvents(teamId, { order: 'asc' })).map((e) => e.kind);
}

async function errorCode(run: Promise<unknown>): Promise<string> {
	try {
		await run;
	} catch (err) {
		if (err instanceof TeamError) return err.code;
		throw err;
	}
	return 'none';
}

describe('simulated billing of a paid team', () => {
	it('starts with the checkout, renews, and tells admins 30 and 7 days before a yearly renewal', async () => {
		const t = await paidTeam('year');
		const sub = (await getSubscription(t.ownerId))!;
		expect(sub).toMatchObject({ status: 'active', interval: 'year', plan: 'team' });
		expect((await teamFor(t.admin))?.billing).toMatchObject({ status: 'active', interval: 'year' });
		expect((await teamFor(t.member))?.billing).toBeNull();

		const end = sub.periodEnd.getTime();
		await runBillingTick(new Date(end - 30 * DAY + HOUR));
		await runBillingTick(new Date(end - 7 * DAY + HOUR));
		expect(await sent(t.admin)).toEqual(['D1T', 'D2T']);
		expect(await sent(t.member)).toEqual([]);
		const mail = sentMails.find((m) => m.to === `${t.admin}@example.test`)!;
		expect(mail.subject).toMatch(/^O plano de equipa de Equipa \w+ renova-se a /);
		expect(mail.text).toContain('/settings/team');

		await runBillingTick(new Date(end + HOUR));
		expect((await getSubscription(t.ownerId))!.periodEnd.toISOString()).toBe(
			addMonths(sub.periodEnd, 12).toISOString()
		);
		expect((await teamFor(t.admin))?.state).toBe('active');
	});

	it('after a failed payment: reminders to admins, the read-only space on day 14, a reminder 30 days later, nothing deleted', async () => {
		const t = await paidTeam();
		await ws.writeNote(siteScope(t.member), `${t.mount}/Plano.md`, 'antes');
		expect(await simulateTeamFailedPayment(t.admin, t0)).toBe(true);
		expect((await teamFor(t.admin))?.billing).toMatchObject({
			status: 'past_due',
			graceEnd: later(14 * DAY)
		});

		await runBillingTick(later(HOUR));
		await runBillingTick(later(3 * DAY + HOUR));
		await runBillingTick(later(7 * DAY + HOUR));
		expect(await sent(t.admin)).toEqual(['D3T', 'D4T', 'D5T']);
		expect(await sent(t.member)).toEqual([]);
		// The space stays writable during the 14 days, and members keep the team's plan.
		expect((await teamFor(t.member))?.state).toBe('active');
		await ws.writeNote(siteScope(t.member), `${t.mount}/Plano.md`, 'durante');
		expect(await getPlan(t.member)).toMatchObject({ id: 'personal', fromTeam: true });

		await runBillingTick(later(14 * DAY + HOUR));
		// Decision 0049: the read-only notice goes to the admins, with the export and the way back.
		expect(await sent(t.admin)).toEqual(['D3T', 'D4T', 'D5T', 'D6T']);
		expect(await sent(t.member)).toEqual([]);
		const notice = sentMails.find(
			(m) => m.to === `${t.admin}@example.test` && m.subject.includes('só de leitura')
		)!;
		expect(notice.subject).toMatch(/^O espaço da equipa Equipa \w+ está só de leitura$/);
		expect(notice.text).toContain('Nada foi apagado');
		expect(notice.text).toContain('Exportar');
		expect(notice.text).toContain('Plano e lugares');

		const [row] = await db.select().from(team).where(eq(team.id, t.teamId));
		expect(row.status).toBe('lapsed');
		expect(await teamFor(t.member)).toMatchObject({ state: 'ended', endedBy: 'payment' });
		expect(await getPlan(t.member)).toMatchObject({ id: 'free', fromTeam: false });
		expect((await listMounts(t.member))[0].access).toBe('read');
		expect((await ws.readNote(siteScope(t.member), `${t.mount}/Plano.md`)).content).toBe('durante');
		await expect(
			ws.writeNote(siteScope(t.member), `${t.mount}/Plano.md`, 'depois')
		).rejects.toMatchObject({ code: 'read_only' });
		expect(await errorCode(inviteMember(t.admin, 'late@example.test'))).toBe('ended');
		expect(await kinds(t.teamId)).toEqual(
			expect.arrayContaining(['payment_failed', 'plan_lapsed'])
		);
		// 30 days after the space turned read-only, one reminder to the admins; no win-back,
		// and nothing more on later ticks.
		await runBillingTick(later(44 * DAY));
		expect(await sent(t.admin)).toEqual(['D3T', 'D4T', 'D5T', 'D6T']);
		await runBillingTick(later(44 * DAY + 2 * HOUR));
		expect(await sent(t.admin)).toEqual(['D3T', 'D4T', 'D5T', 'D6T', 'D8T']);
		expect(await sent(t.member)).toEqual([]);
		const reminder = sentMails.find((m) => m.subject.includes('continua só de leitura'))!;
		expect(reminder.to).toBe(`${t.admin}@example.test`);
		expect(reminder.text).toContain('/settings/team');
		await runBillingTick(later(44 * DAY + 3 * HOUR));
		await runBillingTick(later(104 * DAY + 2 * HOUR));
		expect(await sent(t.admin)).toEqual(['D3T', 'D4T', 'D5T', 'D6T', 'D8T']);

		// A later successful payment (the checkout) restores the team.
		await checkoutTeam(t.admin, { seats: 5, billing });
		expect(await teamFor(t.admin)).toMatchObject({ state: 'active', endedBy: null });
		expect((await getSubscription(t.ownerId))!.status).toBe('active');
		await ws.writeNote(siteScope(t.member), `${t.mount}/Plano.md`, 'depois');
		expect(await getPlan(t.member)).toMatchObject({ id: 'personal', fromTeam: true });
	});

	it('keeps the billing period when a paid team changes its seats, with the share of the days left', async () => {
		const t = await paidTeam();
		const before = (await getSubscription(t.ownerId))!;
		const now = new Date(before.periodEnd.getTime() - 12 * DAY);
		const { proration } = await checkoutTeam(t.admin, { seats: 8, billing }, now);
		expect(proration).toMatchObject({ seatDelta: 3, remainingDays: 12, amount: null });
		expect(proration!.periodDays).toBeGreaterThanOrEqual(28);
		const after = (await getSubscription(t.ownerId))!;
		expect(after.periodEnd.toISOString()).toBe(before.periodEnd.toISOString());
		expect(after.interval).toBe('month');
		expect((await teamFor(t.admin))?.seats).toBe(8);
		const [event] = (await listTeamEvents(t.teamId, { order: 'desc' })).filter(
			(e) => e.kind === 'checkout'
		);
		expect(event.details).toMatchObject({ seats: 8, previousSeats: 5, remainingDays: 12 });

		// Fewer seats too, never below the people in the team.
		const fewer = await checkoutTeam(t.admin, { seats: 6, billing }, now);
		expect(fewer.proration).toMatchObject({ seatDelta: -2, remainingDays: 12 });
		expect(await errorCode(checkoutTeam(t.admin, { seats: 1, billing }, now))).toBe('seats');

		// A team whose payment failed, or that lapsed, starts a new period with its checkout.
		await simulateTeamFailedPayment(t.admin, now);
		const recovered = await checkoutTeam(t.admin, { seats: 6, billing }, now);
		expect(recovered.proration).toBeNull();
		expect((await getSubscription(t.ownerId))!.periodEnd.toISOString()).toBe(
			addMonths(now, 1).toISOString()
		);
	});

	it('sends no reminder to a team that chose the plan again within the 30 days', async () => {
		const t = await paidTeam();
		await simulateTeamFailedPayment(t.admin, t0);
		await runBillingTick(later(14 * DAY + HOUR));
		expect((await teamFor(t.admin))?.state).toBe('ended');
		await checkoutTeam(t.admin, { seats: 5, billing });
		await runBillingTick(later(44 * DAY + 2 * HOUR));
		expect(await sent(t.admin)).not.toContain('D8T');
	});

	it('keeps the team when the payment is fixed before day 14', async () => {
		const t = await paidTeam();
		await simulateTeamFailedPayment(t.admin, t0);
		await runBillingTick(later(HOUR));
		expect(await retryTeamPayment(t.admin, later(2 * DAY))).toBe(true);
		await runBillingTick(later(3 * DAY + HOUR));
		await runBillingTick(later(14 * DAY + HOUR));
		expect(await sent(t.admin)).toEqual(['D3T']);
		expect((await teamFor(t.member))?.state).toBe('active');
		expect((await getSubscription(t.ownerId))!.status).toBe('active');
		expect(await kinds(t.teamId)).toContain('payment_recovered');
	});

	it('lets only admins use the billing tools, and only for a paid team', async () => {
		const t = await paidTeam();
		expect(await errorCode(simulateTeamFailedPayment(t.member))).toBe('forbidden');
		expect(await errorCode(retryTeamPayment(t.member))).toBe('forbidden');
		expect((await getSubscription(t.ownerId))!.status).toBe('active');
		// Nothing to fix while the payment is fine.
		expect(await retryTeamPayment(t.admin)).toBe(false);

		const trialAdmin = await createUser('Trial admin');
		await createTeam({ creatorId: trialAdmin, name: 'Experiência', trial: true });
		expect(await simulateTeamFailedPayment(trialAdmin)).toBe(false);
	});

	it('gives a team paid before simulated billing its first period when the tool is used', async () => {
		const t = await paidTeam();
		await db.delete(subscription).where(eq(subscription.userId, t.ownerId));
		expect(await simulateTeamFailedPayment(t.admin, t0)).toBe(true);
		expect((await getSubscription(t.ownerId))!.status).toBe('past_due');
	});

	it('for one admin, leaves the other teams alone, and only that admin gets the emails', async () => {
		const mine = await paidTeam();
		const theirs = await paidTeam();
		await simulateTeamFailedPayment(mine.admin, t0);
		await simulateTeamFailedPayment(theirs.admin, t0);
		await runBillingTick(later(14 * DAY + HOUR), mine.admin);
		expect((await teamFor(mine.admin))?.state).toBe('ended');
		expect((await teamFor(theirs.admin))?.state).toBe('active');
		expect(await sent(mine.admin)).toEqual(['D6T']);
		expect(await sent(mine.member)).toEqual([]);
		expect(await sent(theirs.admin)).toEqual([]);
		// A member cannot move the team through time.
		await runBillingTick(later(14 * DAY + HOUR), theirs.member);
		expect((await teamFor(theirs.admin))?.state).toBe('active');
	});
});
