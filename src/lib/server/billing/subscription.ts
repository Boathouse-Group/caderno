/**
 * The billing of a paid plan (decisions 0031, 0034 and 0129). The state is what flow D needs:
 * the period and its renewal, a failed payment with 14 days of grace, a cancellation that
 * ends the plan at the end of the period, a pause, and the moment the plan ended. Nothing is
 * ever deleted.
 *
 * Without Stripe the billing is simulated: the checkout "charges" at once, renewals always
 * succeed, and a failed payment only happens through the development tool. A row with a
 * `stripeSubscriptionId` is run by Stripe: its webhooks write the period, the failed payment
 * and the end (`stripe-sync.ts`), the clock here never renews it, and day 14 of a failed
 * payment cancels it in Stripe. Changes the person makes here go to Stripe first.
 *
 * A paid team has the same row, keyed by the account that owns its space. Its emails go to
 * the team's admins (the D*T variants), and on day 14 of a failed payment the team lapses:
 * the space turns read-only and members are back on their own plan, as after a trial.
 */
import { and, eq, gt, inArray, isNull, like, lte, notLike, or } from 'drizzle-orm';
import { cancelAfterDeletion } from '../../../../scripts/stripe-cancel.ts';
import { db } from '#lib/server/db/index.ts';
import { subscription, team, teamMember, userPlan } from '#lib/server/db/schema.ts';
import {
	flowSettings,
	HOUR_MS,
	inWindow,
	LATE_HOURS,
	type EmailId
} from '#lib/server/emails/flows.ts';
import { formatDate, planName, sendFlowEmail, type SendOptions } from '#lib/server/emails/send.ts';
import { logger } from '#lib/server/logger.ts';
import { plansConfig } from '#lib/server/plans/config.ts';
import {
	cancelStripeNow,
	openInvoiceUrl,
	setStripeCancelAtPeriodEnd,
	stripeClient,
	stripeSubscriptionCancelled,
	switchStripeToYear,
	withStripeLock
} from './stripe.ts';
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
	endReason: null,
	paymentUrl: null,
	paymentActionRequired: false
};

/** The Stripe subscription a paid period comes from, and the end of that period. */
export interface StripeLink {
	subscriptionId: string;
	periodEnd: Date;
}

/** Whether Stripe runs this billing (its webhooks write the row), or it is simulated. */
export function runByStripe(sub: Pick<Subscription, 'stripeSubscriptionId'> | null): boolean {
	return Boolean(sub?.stripeSubscriptionId);
}

/**
 * A paid checkout through Stripe for an account (or a team) whose plan another Stripe
 * subscription still runs: two tabs, or two admins of a team. The checkout is refunded.
 */
export class AlreadySubscribed extends Error {}

/**
 * After a checkout: a new paid period starts. Simulated, it is "charged" at once; with
 * `stripe`, Stripe charged it and the period is Stripe's. For a team, `userId` is the account
 * that owns its space, and `q` the checkout's transaction. With `stripe`, a row that has not
 * ended and belongs to another Stripe subscription stays as it is, and `AlreadySubscribed` is
 * thrown, so the caller's transaction applies nothing of the second checkout.
 */
export async function startSubscription(
	userId: string,
	plan: string,
	interval: BillingInterval,
	now = new Date(),
	q: Pick<typeof db, 'insert'> = db,
	stripe?: StripeLink
): Promise<void> {
	const values = {
		plan,
		interval,
		status: 'active' as const,
		periodEnd: stripe?.periodEnd ?? addPeriod(now, interval),
		...cleared,
		stripeSubscriptionId: stripe?.subscriptionId ?? null,
		updatedAt: now
	};
	const replaceable = stripe
		? or(
				eq(subscription.status, 'ended'),
				isNull(subscription.stripeSubscriptionId),
				eq(subscription.stripeSubscriptionId, stripe.subscriptionId)
			)
		: undefined;
	const rows = await q
		.insert(subscription)
		.values({ userId, ...values, createdAt: now })
		.onConflictDoUpdate({ target: subscription.userId, set: values, setWhere: replaceable })
		.returning({ id: subscription.userId });
	if (rows.length === 0) {
		throw new AlreadySubscribed(`${userId} has a running Stripe subscription already`);
	}
}

/**
 * Ends the plan: the free plan for a person, the read-only space for a team. Stripe's
 * cancellation comes through here too, once its webhook says the subscription is over.
 */
export async function endSubscription(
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
	const stripeId = found.sub?.stripeSubscriptionId;
	// With Stripe, under the lock on its subscription: the webhooks this change makes Stripe
	// send wait, and then find the row already written (one end, one email).
	if (stripeId) return withStripeLock(stripeId, () => cancelNow(userId, reason, now));
	return cancelNow(userId, reason, now);
}

async function cancelNow(
	userId: string,
	reason: CancelReason | null,
	now: Date
): Promise<Date | null> {
	const found = await cancellableSubscription(userId);
	if (!found) return null;
	const { sub } = found;
	let endsAt = now;
	// The key names the cancellation, so a second click or request sends nothing more.
	let key: string;
	if (sub?.status === 'active') {
		// Stripe first: a call that fails leaves the plan as it was.
		if (sub.stripeSubscriptionId) await setStripeCancelAtPeriodEnd(sub.stripeSubscriptionId, true);
		// Cancelling again keeps the first moment and reason.
		const again = sub.cancelAtPeriodEnd;
		await db
			.update(subscription)
			.set({
				cancelAtPeriodEnd: true,
				cancelledAt: again ? (sub.cancelledAt ?? now) : now,
				cancelReason: again ? (sub.cancelReason ?? reason) : reason,
				pauseMonths: null,
				updatedAt: now
			})
			.where(and(eq(subscription.userId, userId), eq(subscription.status, 'active')));
		endsAt = sub.periodEnd;
		key = `D7:${sub.periodEnd.toISOString()}`;
	} else {
		if (sub?.stripeSubscriptionId) await cancelStripeOnRequest(sub.stripeSubscriptionId);
		await endSubscription(userId, 'cancelled', now, reason);
		key = `D7:${sub ? sub.periodEnd.toISOString() : 'before-billing'}:ended`;
	}
	await sendFlowEmail(userId, 'D7', {
		key,
		params: (locale) => ({ date: formatDate(endsAt, locale) })
	});
	return endsAt;
}

/**
 * The person cancels a plan that Stripe runs and that is not active (past due): Stripe
 * cancels it now and voids its open invoice. When Stripe cancelled it but the void failed, the
 * plan still ends as the person asked, and the error names the subscription for the owner to
 * void its invoice in the dashboard. When the cancellation itself failed, it throws and
 * nothing changes.
 */
async function cancelStripeOnRequest(stripeSubscriptionId: string): Promise<void> {
	try {
		await cancelStripeNow(stripeSubscriptionId);
	} catch (err) {
		if (!(await stripeSubscriptionCancelled(stripeSubscriptionId).catch(() => false))) throw err;
		logger.error(
			{ err, stripeSubscriptionId },
			'stripe: cancelled, but its open invoice was not voided; void it in the dashboard'
		);
	}
}

/** Takes back a cancellation or a planned pause before the period ends. */
export async function keepSubscription(userId: string, now = new Date()): Promise<boolean> {
	const sub = await getSubscription(userId);
	if (sub?.stripeSubscriptionId && sub.status === 'active' && sub.cancelAtPeriodEnd) {
		await setStripeCancelAtPeriodEnd(sub.stripeSubscriptionId, false);
	}
	const rows = await db
		.update(subscription)
		.set({ cancelAtPeriodEnd: false, cancelledAt: null, pauseMonths: null, updatedAt: now })
		.where(and(eq(subscription.userId, userId), eq(subscription.status, 'active')))
		.returning({ id: subscription.userId });
	return rows.length > 0;
}

/**
 * Whether the person can pause instead of cancelling: only simulated billing pauses. Stripe's
 * paused collection keeps the billing period running, so a paused yearly plan would come back
 * months later without a charge (decision 0129).
 */
export function canPause(sub: Subscription | null): boolean {
	return sub?.status === 'active' && !sub.cancelAtPeriodEnd && !runByStripe(sub);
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
		.where(
			and(
				eq(subscription.userId, userId),
				eq(subscription.status, 'active'),
				isNull(subscription.stripeSubscriptionId)
			)
		)
		.returning({ periodEnd: subscription.periodEnd });
	return rows[0]?.periodEnd ?? null;
}

/**
 * From monthly to annual billing: a new annual period starts now. With Stripe, Stripe charges
 * the year now, less what is left of the month, and the period is Stripe's; it runs under the
 * lock on the subscription, so Stripe's webhook about the change waits for the row. Returns
 * false when there was nothing to switch (no active monthly plan, as after a switch in another
 * tab), before anything is charged.
 */
export async function switchToAnnual(
	userId: string,
	reason: CancelReason | null,
	now = new Date()
): Promise<boolean> {
	const stripeId = (await getSubscription(userId))?.stripeSubscriptionId;
	if (stripeId) return withStripeLock(stripeId, () => switchNow(userId, reason, now));
	return switchNow(userId, reason, now);
}

async function switchNow(userId: string, reason: CancelReason | null, now: Date): Promise<boolean> {
	const sub = await getSubscription(userId);
	if (sub?.status !== 'active' || sub.interval !== 'month') return false;
	const periodEnd = sub.stripeSubscriptionId
		? await switchStripeToYear(sub.stripeSubscriptionId, sub.plan)
		: addPeriod(now, 'year');
	const rows = await db
		.update(subscription)
		.set({
			interval: 'year',
			periodEnd,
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
	if (rows.length === 0 && sub.stripeSubscriptionId) {
		// Stripe charged the year: the row must say so.
		throw new Error(`Stripe switched ${sub.stripeSubscriptionId} to yearly, but its row changed`);
	}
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

/** Development tool: the renewal charge fails now. Simulated billing only. */
export async function simulateFailedPayment(userId: string, now = new Date()): Promise<boolean> {
	const rows = await db
		.update(subscription)
		.set({ status: 'past_due', paymentFailedAt: now, updatedAt: now })
		.where(
			and(
				eq(subscription.userId, userId),
				eq(subscription.status, 'active'),
				isNull(subscription.stripeSubscriptionId)
			)
		)
		.returning({ id: subscription.userId });
	return rows.length > 0;
}

/**
 * After an account was deleted: the Stripe subscriptions that went with it (the deletion
 * plan's `stripeSubscriptions`) are cancelled, so nothing charges a plan that no longer exists,
 * with the code the operator script uses. A failure is logged for the owner to cancel it in
 * the dashboard; the deletion stands.
 */
export async function cancelStripeAfterDeletion(ids: string[]): Promise<void> {
	const stripe = stripeClient();
	if (!stripe || ids.length === 0) return;
	const failed = await cancelAfterDeletion(stripe, ids);
	if (failed.length) {
		logger.error({ stripeSubscriptions: failed }, 'stripe: cancel after account deletion failed');
	}
}

/**
 * Where a person whose payment failed pays it again: Stripe's page for the open invoice
 * (another card, or the bank's confirmation), read from Stripe at that moment. Null for
 * simulated billing, or when Stripe has no open invoice.
 */
export async function paymentPageUrl(userId: string): Promise<string | null> {
	const sub = await getSubscription(userId);
	if (sub?.status !== 'past_due' || !sub.stripeSubscriptionId) return null;
	return (await openInvoiceUrl(sub.stripeSubscriptionId)) ?? sub.paymentUrl;
}

/** The person fixes the payment (simulated): it goes through and a new period starts. */
export async function retryPayment(userId: string, now = new Date()): Promise<boolean> {
	const sub = await getSubscription(userId);
	if (sub?.status !== 'past_due' || sub.stripeSubscriptionId) return false;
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
			params: (locale) => ({ team: t.name, date: formatDate(date, locale) }),
			...failedPaymentOptions(sub, id)
		});
		if (ok) sent++;
	}
	return sent;
}

const FAILED_PAYMENT_REMINDERS: readonly EmailId[] = ['D3', 'D4', 'D5', 'D3T', 'D4T', 'D5T'];

/**
 * With Stripe, Stripe sends nobody anything: a failed-payment reminder's button opens
 * Stripe's page for the open invoice, where the person pays with another card or confirms the
 * payment with their bank, and the first one says so when the bank's confirmation (SCA) is
 * what the payment waits for.
 */
function failedPaymentOptions(
	sub: Subscription,
	id: EmailId
): Pick<SendOptions, 'actionUrl' | 'variant'> {
	if (!sub.paymentUrl || !FAILED_PAYMENT_REMINDERS.includes(id)) return {};
	const confirm = sub.paymentActionRequired && (id === 'D3' || id === 'D3T');
	return { actionUrl: sub.paymentUrl, ...(confirm ? { variant: 'confirm' } : {}) };
}

/**
 * Sends one billing email of flow D: to the person, or a team's variant to its admins (only
 * `onlyUserId` when given). `stamp` names the event the email is about, so it goes once per
 * event. Returns how many went.
 */
async function sendBillingEmail(
	sub: Subscription,
	id: EmailId,
	stamp: Date,
	date: Date,
	onlyUserId?: string
): Promise<number> {
	if (isTeamOwnerId(sub.userId)) {
		if (!(id in TEAM_VARIANT)) return 0;
		const variant = TEAM_VARIANT[id as TeamBillingEmail];
		return sendTeamBillingEmail(sub, variant, stamp, date, onlyUserId);
	}
	const key = `${id}:${stamp.toISOString()}`;
	const sent = await sendFlowEmail(sub.userId, id, {
		key,
		params: datesOf(sub, date),
		...failedPaymentOptions(sub, id)
	});
	return sent ? 1 : 0;
}

/**
 * Day 14 of a failed payment: the notebook moves to the free plan (a team's space turns
 * read-only) and D6 (D6T) says so. Nothing is deleted. Returns how many emails went.
 */
export async function endAfterFailedPayment(
	sub: Subscription,
	now: Date,
	onlyUserId?: string
): Promise<number> {
	await endSubscription(sub.userId, 'payment_failed', now, null);
	return sendBillingEmail(sub, 'D6', sub.paymentFailedAt ?? sub.updatedAt, now, onlyUserId);
}

/**
 * Day 14 of a failed payment that Stripe runs: the subscription is cancelled in Stripe and
 * its open invoice voided, so no later retry charges a plan that ended, then the plan ends
 * here. When Stripe cannot be reached nothing changes, and the next tick tries again.
 */
async function endStripeAfterFailedPayment(
	stripeSubscriptionId: string,
	now: Date,
	onlyUserId?: string
): Promise<number> {
	return withStripeLock(stripeSubscriptionId, async () => {
		const [sub] = await db
			.select()
			.from(subscription)
			.where(eq(subscription.stripeSubscriptionId, stripeSubscriptionId));
		if (sub?.status !== 'past_due') return 0;
		try {
			await cancelStripeNow(stripeSubscriptionId);
		} catch (err) {
			logger.error({ err, stripeSubscriptionId }, 'stripe: day 14 cancellation failed');
			return 0;
		}
		return endAfterFailedPayment(sub, now, onlyUserId);
	});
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
		sent += await sendBillingEmail(sub, id, stamp, date, userId);
	};

	// Paid periods that came to their end: renew, end a cancelled plan, or start a pause.
	// Stripe renews and ends its own subscriptions, and its webhooks write them.
	const periodsDone = await db
		.select()
		.from(subscription)
		.where(
			and(
				eq(subscription.status, 'active'),
				lte(subscription.periodEnd, now),
				isNull(subscription.stripeSubscriptionId),
				own
			)
		);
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
			if (sub.stripeSubscriptionId) {
				sent += await endStripeAfterFailedPayment(sub.stripeSubscriptionId, now, userId);
			} else {
				sent += await endAfterFailedPayment(sub, now, userId);
			}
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
