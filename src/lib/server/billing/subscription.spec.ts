import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sentMails } from '../../../../tests/setup/mail';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { emailLog, subscription, userPlan } from '#lib/server/db/schema.ts';
import { setMarketingConsent } from '#lib/server/emails/send.ts';
import { setPlansConfigForTests } from '#lib/server/plans/config.ts';
import { changePlan, getPlan } from '#lib/server/plans/plans.ts';
import { createTeam } from '#lib/server/teams/teams.ts';
import {
	addMonths,
	cancellableSubscription,
	cancelSubscription,
	getSubscription,
	keepSubscription,
	pauseSubscription,
	resumeNow,
	retryPayment,
	runBillingTick,
	simulateFailedPayment,
	startSubscription,
	switchToAnnual
} from './subscription';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const t0 = new Date();
const later = (ms: number) => new Date(t0.getTime() + ms);

const plan = {
	notes: null,
	notesPerAcceptedInvite: 0,
	notesMax: null,
	assistants: null,
	historyDays: null,
	sharedFolders: null,
	warnAtNotes: []
};

beforeEach(() => {
	sentMails.length = 0;
	setPlansConfigForTests({
		defaultPlan: 'free',
		plans: { free: { ...plan, checkout: false }, personal: { ...plan, checkout: true } }
	});
});
afterEach(() => setPlansConfigForTests(undefined));

async function paidUser(interval: 'month' | 'year' = 'month') {
	const userId = await createUser();
	await changePlan(userId, 'personal');
	await startSubscription(userId, 'personal', interval, t0);
	return userId;
}

async function emails(userId: string): Promise<string[]> {
	const rows = await db
		.select({ id: emailLog.emailId })
		.from(emailLog)
		.where(eq(emailLog.userId, userId));
	return rows.map((r) => r.id).sort();
}

async function planOf(userId: string): Promise<string | undefined> {
	return (await db.select().from(userPlan).where(eq(userPlan.userId, userId)))[0]?.plan;
}

describe('simulated billing and flow D', () => {
	it('adds calendar months, keeping the end of a short month', () => {
		expect(addMonths(new Date('2027-01-31T10:00:00Z'), 1).toISOString()).toBe(
			'2027-02-28T10:00:00.000Z'
		);
		expect(addMonths(new Date('2026-11-26T10:00:00Z'), 12).toISOString()).toBe(
			'2027-11-26T10:00:00.000Z'
		);
	});

	it('renews a period when it ends, without email', async () => {
		const userId = await paidUser('month');
		const first = (await getSubscription(userId))!.periodEnd;
		await runBillingTick(new Date(first.getTime() + HOUR));
		expect((await getSubscription(userId))!.periodEnd.toISOString()).toBe(
			addMonths(first, 1).toISOString()
		);
		expect(await emails(userId)).toEqual([]);
	});

	it('announces a yearly renewal 30 and 7 days before', async () => {
		const userId = await paidUser('year');
		const end = (await getSubscription(userId))!.periodEnd.getTime();
		await runBillingTick(new Date(end - 30 * DAY + HOUR));
		await runBillingTick(new Date(end - 30 * DAY + 2 * HOUR));
		await runBillingTick(new Date(end - 7 * DAY + HOUR));
		expect(await emails(userId)).toEqual(['D1', 'D2']);
		expect(sentMails[0].subject).toContain('O teu plano anual renova-se a');
		// A monthly plan gets no notice.
		const monthly = await paidUser('month');
		const mEnd = (await getSubscription(monthly))!.periodEnd.getTime();
		await runBillingTick(new Date(mEnd - 7 * DAY + HOUR));
		expect(await emails(monthly)).toEqual([]);
	});

	it('after a failed payment: reminders on days 0, 3 and 7, the free plan on day 14, nothing deleted', async () => {
		const userId = await paidUser();
		expect(await simulateFailedPayment(userId, t0)).toBe(true);
		await runBillingTick(later(HOUR));
		await runBillingTick(later(3 * DAY + HOUR));
		await runBillingTick(later(7 * DAY + HOUR));
		expect(await emails(userId)).toEqual(['D3', 'D4', 'D5']);
		expect(await planOf(userId)).toBe('personal');
		await runBillingTick(later(14 * DAY + HOUR));
		expect(await emails(userId)).toEqual(['D3', 'D4', 'D5', 'D6']);
		expect(await planOf(userId)).toBe('free');
		expect(await getSubscription(userId)).toMatchObject({
			status: 'ended',
			endReason: 'payment_failed'
		});
		expect(sentMails.at(-1)?.subject).toBe('O teu caderno passou ao plano grátis');
		expect(sentMails.at(-1)?.text).toContain('Nada foi apagado');
	});

	it('stops the reminders once the payment goes through', async () => {
		const userId = await paidUser();
		await simulateFailedPayment(userId, t0);
		await runBillingTick(later(HOUR));
		expect(await retryPayment(userId, later(2 * DAY))).toBe(true);
		await runBillingTick(later(3 * DAY + HOUR));
		await runBillingTick(later(14 * DAY + HOUR));
		expect(await emails(userId)).toEqual(['D3']);
		expect(await planOf(userId)).toBe('personal');
	});

	it('cancels at the end of the period, confirms it, and wins back after 30 and 90 days with consent', async () => {
		const userId = await paidUser();
		await setMarketingConsent(userId, true);
		const end = (await cancelSubscription(userId, 'not_using', t0))!;
		expect(await emails(userId)).toEqual(['D7']);
		expect(sentMails[0].text).toContain('/settings/data');
		expect(await planOf(userId)).toBe('personal');
		await runBillingTick(new Date(end.getTime() + HOUR));
		expect(await planOf(userId)).toBe('free');
		expect(await getSubscription(userId)).toMatchObject({
			status: 'ended',
			endReason: 'cancelled',
			cancelReason: 'not_using'
		});
		await runBillingTick(new Date(end.getTime() + 30 * DAY + HOUR));
		await runBillingTick(new Date(end.getTime() + 90 * DAY + HOUR));
		expect(await emails(userId)).toEqual(['D7', 'D8', 'D9']);
	});

	it('sends no win-back without consent, or after the person came back', async () => {
		const quiet = await paidUser();
		const end = (await cancelSubscription(quiet, null, t0))!;
		await runBillingTick(new Date(end.getTime() + HOUR));
		await runBillingTick(new Date(end.getTime() + 30 * DAY + HOUR));
		expect(await emails(quiet)).toEqual(['D7']);

		const back = await paidUser();
		await setMarketingConsent(back, true);
		const end2 = (await cancelSubscription(back, null, t0))!;
		await runBillingTick(new Date(end2.getTime() + HOUR));
		await startSubscription(back, 'personal', 'month', new Date(end2.getTime() + DAY));
		await runBillingTick(new Date(end2.getTime() + 30 * DAY + HOUR));
		expect(await emails(back)).toEqual(['D7']);
	});

	it('takes back a cancellation before the period ends', async () => {
		const userId = await paidUser();
		const end = (await cancelSubscription(userId, null, t0))!;
		expect(await keepSubscription(userId)).toBe(true);
		await runBillingTick(new Date(end.getTime() + HOUR));
		expect(await planOf(userId)).toBe('personal');
		expect((await getSubscription(userId))!.status).toBe('active');
	});

	it('pauses on the free plan from the end of the period, then comes back on its own', async () => {
		const userId = await paidUser();
		const starts = await pauseSubscription(userId, 2, 'too_expensive', t0);
		expect(starts).not.toBeNull();
		await runBillingTick(new Date(starts!.getTime() + HOUR));
		const paused = (await getSubscription(userId))!;
		expect(paused.status).toBe('paused');
		expect(paused.pausedUntil?.toISOString()).toBe(addMonths(starts!, 2).toISOString());
		expect(await planOf(userId)).toBe('free');
		await runBillingTick(new Date(paused.pausedUntil!.getTime() + HOUR));
		expect((await getSubscription(userId))!.status).toBe('active');
		expect(await planOf(userId)).toBe('personal');
	});

	it('says 7 days before a pause ends that the plan and its billing come back, once', async () => {
		const userId = await paidUser();
		const starts = (await pauseSubscription(userId, 1, null, t0))!;
		await runBillingTick(new Date(starts.getTime() + HOUR));
		const until = (await getSubscription(userId))!.pausedUntil!;
		await runBillingTick(new Date(until.getTime() - 8 * DAY));
		expect(await emails(userId)).toEqual([]);
		await runBillingTick(new Date(until.getTime() - 7 * DAY + HOUR));
		await runBillingTick(new Date(until.getTime() - 7 * DAY + 2 * HOUR));
		// A service email: it goes without the marketing consent.
		expect(await emails(userId)).toEqual(['D10']);
		const mail = sentMails.at(-1)!;
		expect(mail.subject).toMatch(/^O teu plano volta a /);
		expect(mail.text).toContain('Pessoal');
		expect(mail.text).toContain('/settings/plan');
		await runBillingTick(new Date(until.getTime() + HOUR));
		expect(await emails(userId)).toEqual(['D10']);
		expect(await planOf(userId)).toBe('personal');
	});

	it('sends no pause notice when the pause was ended early', async () => {
		const userId = await paidUser();
		const starts = (await pauseSubscription(userId, 1, null, t0))!;
		await runBillingTick(new Date(starts.getTime() + HOUR));
		const until = (await getSubscription(userId))!.pausedUntil!;
		await resumeNow(userId, new Date(starts.getTime() + DAY));
		await runBillingTick(new Date(until.getTime() - 7 * DAY + HOUR));
		expect(await emails(userId)).toEqual([]);
	});

	it('resumes a pause early, and switches a monthly plan to yearly', async () => {
		const userId = await paidUser();
		const starts = await pauseSubscription(userId, 1, null, t0);
		await runBillingTick(new Date(starts!.getTime() + HOUR));
		expect(await resumeNow(userId, new Date(starts!.getTime() + DAY))).toBe(true);
		expect(await planOf(userId)).toBe('personal');

		const other = await paidUser('month');
		expect(await switchToAnnual(other, 'too_expensive', t0)).toBe(true);
		const sub = (await getSubscription(other))!;
		expect(sub.interval).toBe('year');
		expect(sub.periodEnd.toISOString()).toBe(addMonths(t0, 12).toISOString());
		expect(await switchToAnnual(other, null, t0)).toBe(false);
	});

	it('ends a plan from before simulated billing at once when cancelled', async () => {
		const userId = await createUser();
		await changePlan(userId, 'personal');
		const end = await cancelSubscription(userId, 'other', t0);
		expect(end?.getTime()).toBe(t0.getTime());
		expect(await planOf(userId)).toBe('free');
		const [row] = await db.select().from(subscription).where(eq(subscription.userId, userId));
		expect(row).toMatchObject({ status: 'ended', plan: 'personal', cancelReason: 'other' });
	});
});

describe('who can cancel, and cancelling twice', () => {
	const rowOf = async (userId: string) =>
		(await db.select().from(subscription).where(eq(subscription.userId, userId)))[0];

	it('lets a paused subscription be cancelled: it ends at once and D7 goes once', async () => {
		const userId = await paidUser();
		const starts = (await pauseSubscription(userId, 2, null, t0))!;
		await runBillingTick(new Date(starts.getTime() + HOUR));
		expect((await getSubscription(userId))!.status).toBe('paused');
		expect(await cancellableSubscription(userId)).not.toBeNull();

		const at = new Date(starts.getTime() + DAY);
		expect((await cancelSubscription(userId, 'not_using', at))?.getTime()).toBe(at.getTime());
		expect(await rowOf(userId)).toMatchObject({
			status: 'ended',
			endReason: 'cancelled',
			cancelReason: 'not_using',
			pausedUntil: null
		});
		expect(await planOf(userId)).toBe('free');
		expect(await emails(userId)).toEqual(['D7']);
		// The pause no longer brings the plan back.
		await runBillingTick(new Date(starts.getTime() + 90 * DAY));
		expect(await planOf(userId)).toBe('free');
	});

	it('lets a subscription with a failed payment be cancelled', async () => {
		const userId = await paidUser();
		await simulateFailedPayment(userId, t0);
		expect(await cancelSubscription(userId, null, later(DAY))).not.toBeNull();
		expect(await rowOf(userId)).toMatchObject({ status: 'ended', endReason: 'cancelled' });
		expect(await planOf(userId)).toBe('free');
	});

	it('does nothing for someone on the default plan: no row, no email, no D8 or D9', async () => {
		const userId = await createUser();
		await setMarketingConsent(userId, true);
		expect(await cancellableSubscription(userId)).toBeNull();
		expect(await cancelSubscription(userId, 'other', t0)).toBeNull();
		expect(await rowOf(userId)).toBeUndefined();
		await runBillingTick(later(31 * DAY));
		expect(await emails(userId)).toEqual([]);
		expect(sentMails.filter((m) => m.to === `${userId}@example.test`)).toHaveLength(0);
	});

	it('does nothing for a plan that comes from a team, nor for one that already ended', async () => {
		setPlansConfigForTests({
			defaultPlan: 'free',
			plans: { free: { ...plan, checkout: false }, personal: { ...plan, checkout: true } },
			teams: {
				memberPlan: 'personal',
				minSeats: 3,
				maxSeats: 20,
				trial: { days: 21, seats: 4 },
				checkout: true
			}
		});
		const member = await createUser();
		await createTeam({ creatorId: member, name: 'Equipa de teste', trial: true });
		expect((await getPlan(member))?.fromTeam).toBe(true);
		expect(await cancelSubscription(member, null, t0)).toBeNull();
		expect(await rowOf(member)).toBeUndefined();

		const gone = await paidUser();
		await cancelSubscription(gone, null, t0);
		await runBillingTick(later(40 * DAY));
		const ended = await rowOf(gone);
		expect(ended.status).toBe('ended');
		expect(await cancelSubscription(gone, 'other', later(41 * DAY))).toBeNull();
		expect((await rowOf(gone)).endedAt).toEqual(ended.endedAt);
	});

	it('does not reset a cancellation or send D7 again when it is repeated', async () => {
		const userId = await paidUser();
		const first = (await cancelSubscription(userId, 'not_using', t0))!;
		const before = await rowOf(userId);
		const again = await cancelSubscription(userId, 'other', later(HOUR));
		expect(again?.getTime()).toBe(first.getTime());
		expect(await rowOf(userId)).toMatchObject({
			cancelReason: 'not_using',
			cancelledAt: before.cancelledAt
		});
		expect(await emails(userId)).toEqual(['D7']);
		expect(sentMails).toHaveLength(1);
	});

	it('sends D7 once for a double click on a plan that ends at once', async () => {
		const userId = await paidUser();
		await simulateFailedPayment(userId, t0);
		await Promise.all([
			cancelSubscription(userId, null, later(DAY)),
			cancelSubscription(userId, null, later(DAY + 5))
		]);
		expect(await emails(userId)).toEqual(['D7']);
	});

	it('leaves a billing tick that is scoped to one person alone for the others', async () => {
		const mine = await paidUser();
		const other = await paidUser();
		await simulateFailedPayment(mine, t0);
		await simulateFailedPayment(other, t0);
		await runBillingTick(later(14 * DAY + HOUR), mine);
		expect(await planOf(mine)).toBe('free');
		expect(await planOf(other)).toBe('personal');
		expect((await getSubscription(other))!.status).toBe('past_due');
		expect(await emails(other)).toEqual([]);
	});
});
