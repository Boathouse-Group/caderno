/**
 * Simulated billing of a paid plan (decisions 0031 and 0034). There is no payment provider:
 * the checkout "charges" at once, renewals always succeed, and a failed payment only
 * happens through the development tool. The state is what flow D needs: the period and its
 * renewal, a failed payment with 14 days of grace, a cancellation that ends the plan at the
 * end of the period, a pause, and the moment the plan ended. Nothing is ever deleted.
 *
 * A paid team has the same row, keyed by the account that owns its space. Its emails go to
 * the team's admins (the D*T variants), and on day 14 of a failed payment the team lapses:
 * the space turns read-only and members are back on their own plan, as after a trial.
 */
import { and, eq, gt, inArray, isNull, like, lte, notLike, or } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { subscription, team, teamMember, userPlan } from '#lib/server/db/schema.ts';
import {
	flowSettings,
	HOUR_MS,
	inWindow,
	LATE_HOURS,
	type EmailId
} from '#lib/server/emails/flows.ts';
import { formatDate, planName, sendFlowEmail } from '#lib/server/emails/send.ts';
import { plansConfig } from '#lib/server/plans/config.ts';
import { changePlan, getPlan, returnToDefaultPlan } from '#lib/server/plans/plans.ts';
import { recordTeamEvent } from '#lib/server/teams/audit.ts';
import { isTeamOwnerId, TEAM_OWNER_ID_PREFIX } from '#lib/server/teams/state.ts';
import { administeredBy } from '#lib/server/teams/trial.ts';

export type BillingInterval = 'month' | 'year';
export type Subscription = typeof subscription.$inferSelect;

/** The one question of the cancellation. */
export const CANCEL_REASONS = [
	'too_expensive',
	'not_using',
	'missing_feature',
	'other_tool',
	'other'
] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

/** A pause can last this many months. */
export const PAUSE_MONTHS = [1, 2, 3] as const;

/** Adds calendar months in UTC, keeping the day or the last day of a shorter month. */
export function addMonths(from: Date, months: number): Date {
	const d = new Date(from);
	const day = d.getUTCDate();
	d.setUTCDate(1);
	d.setUTCMonth(d.getUTCMonth() + months);
	const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
	d.setUTCDate(Math.min(day, last));
	return d;
}

export function addPeriod(from: Date, interval: BillingInterval): Date {
	return addMonths(from, interval === 'year' ? 12 : 1);
}

/** The first period end after `now`, counting whole periods from `from`. */
function nextPeriodEnd(from: Date, interval: BillingInterval, now: Date): Date {
	let end = addPeriod(from, interval);
	while (end <= now) end = addPeriod(end, interval);
	return end;
}

/** When a plan whose payment failed at `failedAt` moves to the free plan (day 14 by default). */
export function graceEnd(failedAt: Date): Date {
	return new Date(failedAt.getTime() + flowSettings().delayHours('D6') * HOUR_MS);
}

export async function getSubscription(userId: string): Promise<Subscription | null> {
	const [row] = await db.select().from(subscription).where(eq(subscription.userId, userId));
	return row ?? null;
}

const cleared = {
	cancelAtPeriodEnd: false,
	cancelReason: null,
	cancelledAt: null,
	pauseMonths: null,
	pausedUntil: null,
	paymentFailedAt: null,
	endedAt: null,
	endReason: null
};

/**
 * After the simulated checkout: a new paid period starts and is "charged" at once. For a
 * team, `userId` is the account that owns its space, and `q` the checkout's transaction.
 */
export async function startSubscription(
	userId: string,
	plan: string,
	interval: BillingInterval,
	now = new Date(),
	q: Pick<typeof db, 'insert'> = db
): Promise<void> {
	const values = {
		plan,
		interval,
		status: 'active' as const,
		periodEnd: addPeriod(now, interval),
		...cleared,
		updatedAt: now
	};
	await q
		.insert(subscription)
		.values({ userId, ...values, createdAt: now })
		.onConflictDoUpdate({ target: subscription.userId, set: values });
}

async function endSubscription(
	userId: string,
	reason: 'cancelled' | 'payment_failed',
	at: Date,
	cancelReason: string | null
): Promise<void> {
	const ended = {
		status: 'ended' as const,
		endedAt: at,
		endReason: reason,
		cancelAtPeriodEnd: false,
		pauseMonths: null,
		pausedUntil: null,
		updatedAt: at
	};
	const updated = await db
		.update(subscription)
		.set({
			...ended,
			...(reason === 'cancelled' ? { cancelReason, cancelledAt: at } : {})
		})
		.where(eq(subscription.userId, userId))
		.returning({ id: subscription.userId });
	if (updated.length === 0) {
		// A paid plan from before simulated billing existed.
		const [own] = await db.select().from(userPlan).where(eq(userPlan.userId, userId));
		await db.insert(subscription).values({
			userId,
			plan: own?.plan ?? 'unknown',
			interval: 'month',
			periodEnd: at,
			...ended,
			cancelReason,
			cancelledAt: reason === 'cancelled' ? at : null
		});
	}
	if (isTeamOwnerId(userId)) await lapseTeam(userId);
	else await returnToDefaultPlan(userId);
}

/**
 * A paid team whose payment failed for 14 days becomes read-only, like a trial that ended:
 * members are back on their own plan and nothing is deleted. A later checkout brings it back.
 */
async function lapseTeam(ownerUserId: string): Promise<void> {
	await db.transaction(async (tx) => {
		const lapsed = await tx
			.update(team)
			.set({ status: 'lapsed', updatedAt: new Date() })
			.where(and(eq(team.ownerUserId, ownerUserId), eq(team.status, 'active')))
			.returning({ id: team.id });
		for (const t of lapsed) {
			await recordTeamEvent({ teamId: t.id, kind: 'plan_lapsed', actorId: null }, tx);
		}
	});
}

const CANCELLABLE: readonly string[] = ['active', 'past_due', 'paused'];

/**
 * The paid personal subscription that can be cancelled, paused or switched: one that is
 * active, past due or paused, or a paid plan from before simulated billing existed (`sub`
 * null). Null for anyone else: the default plan, a plan that comes from a team, a plan that
 * already ended.
 */
export async function cancellableSubscription(
	userId: string
): Promise<{ sub: Subscription | null } | null> {
	const sub = await getSubscription(userId);
	if (sub) return CANCELLABLE.includes(sub.status) ? { sub } : null;
	const plan = await getPlan(userId);
	// A plan an admin set by hand is not the person's to cancel.
	const paid = plan && !plan.fromTeam && !plan.byAdmin && plan.id !== plansConfig()?.defaultPlan;
	return paid ? { sub: null } : null;
}

/**
 * Cancels the paid plan. A running period ends at its end, with the plan on until then;
 * a plan with a failed payment, a paused one, or one without simulated billing ends now.
 * Sends the confirmation (D7) once per cancellation, and returns when the plan ends, or
 * null when there is nothing to cancel. Doing it again changes nothing.
 */
export async function cancelSubscription(
	userId: string,
	reason: CancelReason | null,
	now = new Date()
): Promise<Date | null> {
	const found = await cancellableSubscription(userId);
	if (!found) return null;
	const { sub } = found;
	let endsAt = now;
	// The key names the cancellation, so a second click or request sends nothing more.
	let key: string;
	if (sub?.status === 'active') {
		await db
			.update(subscription)
			.set({
				cancelAtPeriodEnd: true,
				cancelledAt: now,
				cancelReason: reason,
				pauseMonths: null,
				updatedAt: now
			})
			.where(
				and(
					eq(subscription.userId, userId),
					eq(subscription.status, 'active'),
					eq(subscription.cancelAtPeriodEnd, false)
				)
			);
		endsAt = sub.periodEnd;
		key = `D7:${sub.periodEnd.toISOString()}`;
	} else {
		await endSubscription(userId, 'cancelled', now, reason);
		key = `D7:${sub ? sub.periodEnd.toISOString() : 'before-billing'}:ended`;
	}
	await sendFlowEmail(userId, 'D7', {
		key,
		params: (locale) => ({ date: formatDate(endsAt, locale) })
	});
	return endsAt;
}

/** Takes back a cancellation or a planned pause before the period ends. */
export async function keepSubscription(userId: string, now = new Date()): Promise<boolean> {
	const rows = await db
		.update(subscription)
		.set({ cancelAtPeriodEnd: false, cancelledAt: null, pauseMonths: null, updatedAt: now })
		.where(and(eq(subscription.userId, userId), eq(subscription.status, 'active')))
		.returning({ id: subscription.userId });
	return rows.length > 0;
}

/**
 * Pauses instead of cancelling: at the end of the paid period the notebook moves to the free
 * plan for `months`, then the plan and its billing come back on their own.
 */
export async function pauseSubscription(
	userId: string,
	months: number,
	reason: CancelReason | null,
	now = new Date()
): Promise<Date | null> {
	if (!(PAUSE_MONTHS as readonly number[]).includes(months)) return null;
	const rows = await db
		.update(subscription)
		.set({ pauseMonths: months, cancelAtPeriodEnd: false, cancelReason: reason, updatedAt: now })
		.where(and(eq(subscription.userId, userId), eq(subscription.status, 'active')))
		.returning({ periodEnd: subscription.periodEnd });
	return rows[0]?.periodEnd ?? null;
}

/** From monthly to annual billing: a new annual period starts now. */
export async function switchToAnnual(
	userId: string,
	reason: CancelReason | null,
	now = new Date()
): Promise<boolean> {
	const rows = await db
		.update(subscription)
		.set({
			interval: 'year',
			periodEnd: addPeriod(now, 'year'),
			cancelAtPeriodEnd: false,
			cancelledAt: null,
			pauseMonths: null,
			cancelReason: reason,
			updatedAt: now
		})
		.where(
			and(
				eq(subscription.userId, userId),
				eq(subscription.status, 'active'),
				eq(subscription.interval, 'month')
			)
		)
		.returning({ id: subscription.userId });
	return rows.length > 0;
}

/** Ends a pause early: the plan comes back with a new paid period. */
export async function resumeNow(userId: string, now = new Date()): Promise<boolean> {
	const sub = await getSubscription(userId);
	if (sub?.status !== 'paused') return false;
	await resume(sub, now, now);
	return true;
}

async function resume(sub: Subscription, from: Date, now: Date): Promise<void> {
	await db
		.update(subscription)
		.set({
			status: 'active',
			pausedUntil: null,
			periodEnd: nextPeriodEnd(from, sub.interval, now),
			updatedAt: now
		})
		.where(eq(subscription.userId, sub.userId));
	await changePlan(sub.userId, sub.plan);
}

/** Development tool: the renewal charge fails now. */
export async function simulateFailedPayment(userId: string, now = new Date()): Promise<boolean> {
	const rows = await db
		.update(subscription)
		.set({ status: 'past_due', paymentFailedAt: now, updatedAt: now })
		.where(and(eq(subscription.userId, userId), eq(subscription.status, 'active')))
		.returning({ id: subscription.userId });
	return rows.length > 0;
}

/** The person fixes the payment (simulated): it goes through and a new period starts. */
export async function retryPayment(userId: string, now = new Date()): Promise<boolean> {
	const sub = await getSubscription(userId);
	if (sub?.status !== 'past_due') return false;
	await db
		.update(subscription)
		.set({
			status: 'active',
			paymentFailedAt: null,
			periodEnd: addPeriod(now, sub.interval),
			updatedAt: now
		})
		.where(eq(subscription.userId, userId));
	return true;
}

function datesOf(sub: Subscription, date: Date) {
	return (locale: 'en' | 'pt-pt') => ({
		plan: planName(sub.plan, locale),
		date: formatDate(date, locale)
	});
}

/** The emails of flow D that a paid team gets, as their team variants. */
type TeamBillingEmail = 'D1' | 'D2' | 'D3' | 'D4' | 'D5' | 'D6';
const TEAM_VARIANT: Record<TeamBillingEmail, EmailId> = {
	D1: 'D1T',
	D2: 'D2T',
	D3: 'D3T',
	D4: 'D4T',
	D5: 'D5T',
	D6: 'D6T'
};

const teamOwnerPattern = `${TEAM_OWNER_ID_PREFIX.replaceAll('_', '\\_')}%`;
const isPersonalSubscription = notLike(subscription.userId, teamOwnerPattern);
const isTeamSubscription = like(subscription.userId, teamOwnerPattern);

/**
 * Sends a billing email of a team to its admins (decision 0049: the read-only notice and its
 * reminder too, which tell them how to export and how to choose the plan again). With
 * `onlyUserId`, only that person gets it. `onlyIfLapsed` skips a team that is paid again.
 */
async function sendTeamBillingEmail(
	sub: Subscription,
	id: EmailId,
	stamp: Date,
	date: Date,
	onlyUserId?: string,
	onlyIfLapsed = false
): Promise<number> {
	const [t] = await db.select().from(team).where(eq(team.ownerUserId, sub.userId));
	if (!t || !flowSettings().enabled(id)) return 0;
	if (onlyIfLapsed && t.status !== 'lapsed') return 0;
	const people = await db
		.select({ userId: teamMember.userId })
		.from(teamMember)
		.where(
			and(
				eq(teamMember.teamId, t.id),
				eq(teamMember.role, 'admin'),
				onlyUserId ? eq(teamMember.userId, onlyUserId) : undefined
			)
		);
	let sent = 0;
	for (const p of people) {
		const ok = await sendFlowEmail(p.userId, id, {
			key: `${id}:${t.id}:${stamp.toISOString()}`,
			params: (locale) => ({ team: t.name, date: formatDate(date, locale) })
		});
		if (ok) sent++;
	}
	return sent;
}

/**
 * One pass of the billing clock, as if it were `now`: renewals, the ends of cancelled plans
 * and of pauses, the notice before a pause ends, the failed-payment reminders and the move
 * to the free plan on day 14 (for a team, the read-only space), annual renewal notices and
 * win-back emails. With `userId` it only looks at that person's subscription and those of
 * the teams they administer, and only that person gets the emails. Returns how many went.
 */
export async function runBillingTick(now = new Date(), userId?: string): Promise<number> {
	if (!plansConfig()) return 0;
	const own = userId
		? or(
				eq(subscription.userId, userId),
				inArray(
					subscription.userId,
					db.select({ id: team.ownerUserId }).from(team).where(administeredBy(userId))
				)
			)
		: undefined;
	const s = flowSettings();
	const hours = (id: EmailId) => s.delayHours(id) * HOUR_MS;
	let sent = 0;
	/** `stamp` names the event the email is about, so it goes once per event. */
	const send = async (sub: Subscription, id: EmailId, stamp: Date, date: Date) => {
		if (isTeamOwnerId(sub.userId)) {
			if (id in TEAM_VARIANT) {
				const variant = TEAM_VARIANT[id as TeamBillingEmail];
				sent += await sendTeamBillingEmail(sub, variant, stamp, date, userId);
			}
			return;
		}
		const key = `${id}:${stamp.toISOString()}`;
		if (await sendFlowEmail(sub.userId, id, { key, params: datesOf(sub, date) })) sent++;
	};

	// Paid periods that came to their end: renew, end a cancelled plan, or start a pause.
	const periodsDone = await db
		.select()
		.from(subscription)
		.where(and(eq(subscription.status, 'active'), lte(subscription.periodEnd, now), own));
	for (const sub of periodsDone) {
		if (sub.cancelAtPeriodEnd) {
			await endSubscription(sub.userId, 'cancelled', sub.periodEnd, sub.cancelReason);
		} else if (sub.pauseMonths) {
			await db
				.update(subscription)
				.set({
					status: 'paused',
					pausedUntil: addMonths(sub.periodEnd, sub.pauseMonths),
					pauseMonths: null,
					updatedAt: now
				})
				.where(eq(subscription.userId, sub.userId));
			await returnToDefaultPlan(sub.userId);
		} else {
			let end = sub.periodEnd;
			while (end <= now) end = addPeriod(end, sub.interval);
			await db
				.update(subscription)
				.set({ periodEnd: end, updatedAt: now })
				.where(eq(subscription.userId, sub.userId));
		}
	}

	// Pauses that ran out.
	const pausesDone = await db
		.select()
		.from(subscription)
		.where(and(eq(subscription.status, 'paused'), lte(subscription.pausedUntil, now), own));
	for (const sub of pausesDone) await resume(sub, sub.pausedUntil!, now);

	// Pauses that end soon: the plan and its billing come back (a service email).
	if (s.enabled('D10')) {
		const comingBack = await db
			.select()
			.from(subscription)
			.where(
				and(
					eq(subscription.status, 'paused'),
					gt(subscription.pausedUntil, now),
					lte(subscription.pausedUntil, new Date(now.getTime() + hours('D10'))),
					own
				)
			);
		for (const sub of comingBack) {
			const until = sub.pausedUntil!;
			if (inWindow(now, new Date(until.getTime() - hours('D10')))) {
				await send(sub, 'D10', until, until);
			}
		}
	}

	// Failed payments: reminders on days 0, 3 and 7, the free plan (or, for a team, the
	// read-only space) on day 14.
	const pastDue = await db
		.select()
		.from(subscription)
		.where(and(eq(subscription.status, 'past_due'), own));
	for (const sub of pastDue) {
		const failed = sub.paymentFailedAt ?? sub.updatedAt;
		const deadline = graceEnd(failed);
		if (now >= deadline) {
			await endSubscription(sub.userId, 'payment_failed', now, null);
			await send(sub, 'D6', failed, now);
			continue;
		}
		for (const id of ['D3', 'D4', 'D5'] as const) {
			if (inWindow(now, new Date(failed.getTime() + hours(id)))) {
				await send(sub, id, failed, deadline);
			}
		}
	}

	// Annual renewal notices, 30 and 7 days before.
	const horizon = new Date(now.getTime() + Math.max(hours('D1'), hours('D2')));
	const renewing = await db
		.select()
		.from(subscription)
		.where(
			and(
				eq(subscription.status, 'active'),
				eq(subscription.interval, 'year'),
				eq(subscription.cancelAtPeriodEnd, false),
				isNull(subscription.pauseMonths),
				gt(subscription.periodEnd, now),
				lte(subscription.periodEnd, horizon),
				own
			)
		);
	for (const sub of renewing) {
		for (const id of ['D1', 'D2'] as const) {
			if (inWindow(now, new Date(sub.periodEnd.getTime() - hours(id)))) {
				await send(sub, id, sub.periodEnd, sub.periodEnd);
			}
		}
	}

	// Win-back, 30 and 90 days after a personal plan ended, until the person comes back.
	// A team that lapsed gets no win-back: its admins see the read-only space and the plan.
	const oldest = new Date(
		now.getTime() - Math.max(hours('D8'), hours('D9')) - LATE_HOURS * HOUR_MS
	);
	const ended = await db
		.select()
		.from(subscription)
		.where(
			and(
				eq(subscription.status, 'ended'),
				gt(subscription.endedAt, oldest),
				isPersonalSubscription,
				own
			)
		);
	for (const sub of ended) {
		for (const id of ['D8', 'D9'] as const) {
			if (s.enabled(id) && inWindow(now, new Date(sub.endedAt!.getTime() + hours(id)))) {
				await send(sub, id, sub.endedAt!, sub.endedAt!);
			}
		}
	}

	// A team still read-only 30 days after it lapsed: one reminder to its admins (a service
	// email, decision 0049), and nothing after it.
	if (s.enabled('D8T')) {
		const lapsedTeams = await db
			.select()
			.from(subscription)
			.where(
				and(
					eq(subscription.status, 'ended'),
					eq(subscription.endReason, 'payment_failed'),
					gt(subscription.endedAt, new Date(now.getTime() - hours('D8T') - LATE_HOURS * HOUR_MS)),
					isTeamSubscription,
					own
				)
			);
		for (const sub of lapsedTeams) {
			if (inWindow(now, new Date(sub.endedAt!.getTime() + hours('D8T')))) {
				sent += await sendTeamBillingEmail(sub, 'D8T', sub.endedAt!, sub.endedAt!, userId, true);
			}
		}
	}
	return sent;
}
