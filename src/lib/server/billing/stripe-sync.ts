/**
 * Stripe's webhooks write the app's billing states (decisions 0031 and 0129). Every event that
 * concerns a subscription leads to the same step: read the subscription from Stripe as it is
 * now and bring the `subscription` row to it, under a lock on that subscription. So a retried,
 * repeated or late event changes nothing, and the order the events arrive in does not matter.
 * Handled event ids are recorded, and a repeated delivery is answered without work.
 *
 * Stripe state            the app's state
 * active, trialing        active, with Stripe's period end and cancellation at its end
 * past_due, unpaid        past_due: the 14 days and the D3 to D6 emails of the billing clock
 * canceled                ended: cancelled, or payment_failed when it was past due (D6)
 * incomplete, paused      nothing (Checkout finishes its own payment; the app never pauses)
 */
import type Stripe from 'stripe';
import { eq } from 'drizzle-orm';
import { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { stripeEvent, subscription, team, user } from '#lib/server/db/schema.ts';
import { sendFlowEmail } from '#lib/server/emails/send.ts';
import { logger } from '#lib/server/logger.ts';
import { checkoutPlans, recordPaidCheckout } from '#lib/server/plans/plans.ts';
import { pricingConfig } from '#lib/server/site/pricing.ts';
import { recordTeamEvent } from '#lib/server/teams/audit.ts';
import { isTeamOwnerId } from '#lib/server/teams/state.ts';
import {
	activatePaidTeam,
	createTeam,
	TEAM_SUBSCRIPTION_PLAN,
	teamCheckout,
	TeamError
} from '#lib/server/teams/teams.ts';
import {
	AlreadySubscribed,
	endAfterFailedPayment,
	endSubscription,
	startSubscription,
	type Subscription
} from './subscription.ts';
import {
	cancelStripeNow,
	keepToCards,
	stripeClient,
	stripePeriodEnd,
	upsertCustomer,
	withStripeLock
} from './stripe.ts';

/** The events the webhook endpoint subscribes to; any other is recorded and ignored. */
export const STRIPE_EVENTS = [
	'checkout.session.completed',
	'customer.subscription.created',
	'customer.subscription.updated',
	'customer.subscription.deleted',
	'invoice.paid',
	'invoice.payment_failed',
	'invoice.payment_action_required'
] as const;

function idOf(ref: string | { id: string }): string {
	return typeof ref === 'string' ? ref : ref.id;
}

/** The subscription an event is about, or null when it is about none. */
export function subscriptionOfEvent(event: Stripe.Event): string | null {
	switch (event.type) {
		case 'checkout.session.completed': {
			const session = event.data.object;
			return session.mode === 'subscription' && session.subscription
				? idOf(session.subscription)
				: null;
		}
		case 'customer.subscription.created':
		case 'customer.subscription.updated':
		case 'customer.subscription.deleted':
			return event.data.object.id;
		case 'invoice.paid':
		case 'invoice.payment_failed':
		case 'invoice.payment_action_required': {
			const ref = event.data.object.parent?.subscription_details?.subscription;
			return ref ? idOf(ref) : null;
		}
		default:
			return null;
	}
}

/**
 * Handles one verified webhook event. Throws when the work failed, so the endpoint answers
 * with an error and Stripe sends the event again.
 */
export async function handleStripeEvent(
	event: Stripe.Event,
	now = new Date()
): Promise<'handled' | 'repeated' | 'ignored'> {
	const [seen] = await db
		.select({ id: stripeEvent.id })
		.from(stripeEvent)
		.where(eq(stripeEvent.id, event.id));
	if (seen) return 'repeated';
	const subscriptionId = subscriptionOfEvent(event);
	if (subscriptionId) await syncStripeSubscription(subscriptionId, now);
	await db.insert(stripeEvent).values({ id: event.id, type: event.type }).onConflictDoNothing();
	return subscriptionId ? 'handled' : 'ignored';
}

/** What the return from Checkout found: the plan is in place, the payment was refunded, or neither is known yet. */
export type CheckoutOutcome = 'done' | 'refused' | 'pending';

/**
 * The return from Checkout: the subscription starts here when its webhook has not arrived
 * yet, so the page that follows already shows the plan. Returns what the checkout bought, or
 * nothing for a session that Stripe does not know (an address typed or changed by hand), and
 * the outcome. A failure here is logged and answered as pending: the person has paid, and
 * Stripe sends the webhook again.
 */
export async function completeCheckout(
	sessionId: string
): Promise<{ kind: 'personal' | 'team' | null; outcome: CheckoutOutcome }> {
	const stripe = stripeClient();
	if (!stripe) return { kind: null, outcome: 'done' };
	let kind: 'personal' | 'team' | null = null;
	try {
		let session: Stripe.Checkout.Session;
		try {
			session = await stripe.checkout.sessions.retrieve(sessionId);
		} catch (err) {
			if ((err as { type?: string }).type !== 'StripeInvalidRequestError') throw err;
			logger.info('stripe: a return from Checkout with a session that Stripe does not know');
			return { kind: null, outcome: 'done' };
		}
		if (session.mode !== 'subscription' || session.status !== 'complete' || !session.subscription) {
			return { kind: null, outcome: 'done' };
		}
		const bought = session.metadata?.caderno_kind;
		kind = bought === 'personal' ? 'personal' : bought ? 'team' : null;
		const result = await syncStripeSubscription(idOf(session.subscription));
		return { kind, outcome: result === 'refused' ? 'refused' : 'done' };
	} catch (err) {
		logger.error(
			{ err, session: sessionId },
			'stripe: the return from Checkout failed; the webhook retries'
		);
		return { kind, outcome: 'pending' };
	}
}

/** Brings the app's billing to the subscription as Stripe has it now. */
export async function syncStripeSubscription(
	id: string,
	now = new Date()
): Promise<'done' | 'refused'> {
	return withStripeLock(id, () => syncLocked(id, now));
}

/** A subscription Stripe charged, which the app can start a paid period from. */
const STARTED: readonly Stripe.Subscription.Status[] = ['active', 'trialing', 'past_due'];

async function syncLocked(id: string, now: Date): Promise<'done' | 'refused'> {
	const stripe = stripeClient();
	if (!stripe) return 'done';
	const s = await stripe.subscriptions.retrieve(id, { expand: ['latest_invoice'] });
	const find = () =>
		db.select().from(subscription).where(eq(subscription.stripeSubscriptionId, id));
	let [row] = await find();
	if (!row) {
		if (!STARTED.includes(s.status)) {
			// Cancelled with no row: a checkout that an earlier delivery refused, or one cancelled otherwise.
			return s.metadata?.caderno_kind && (await wasRefunded(stripe, s)) ? 'refused' : 'done';
		}
		const started = await startFromStripe(stripe, s, now);
		if (started !== 'started') return started === 'refused' ? 'refused' : 'done';
		[row] = await find();
		if (!row) return 'done';
	}
	await applyStripeState(stripe, row, s, now);
	// On every sync, so a failure after the period started is made good by the next delivery.
	if (STARTED.includes(s.status) && row.status !== 'ended') await keepToCards(s);
	return 'done';
}

interface Paid {
	interval: 'month' | 'year';
	seats: number;
	customerId: string;
	billing: { name: string; country: string; vatNumber?: string };
}

/** The checkout's details, read back from the Stripe customer they were saved on. */
async function paidDetails(stripe: Stripe, s: Stripe.Subscription): Promise<Paid | null> {
	const item = s.items.data[0];
	const raw = item?.price.recurring?.interval;
	const interval = raw === 'month' ? 'month' : raw === 'year' ? 'year' : null;
	if (!item || !interval) return null;
	const customerId = idOf(s.customer);
	const customer = await stripe.customers.retrieve(customerId, { expand: ['tax_ids'] });
	if (customer.deleted) return null;
	const vatNumber = customer.metadata?.vat_number || customer.tax_ids?.data[0]?.value || undefined;
	return {
		interval,
		seats: item.quantity ?? 1,
		customerId,
		billing: {
			name: customer.name ?? '',
			country: customer.address?.country ?? '',
			...(vatNumber ? { vatNumber } : {})
		}
	};
}

/** The refunds of a payment that hold money back: the ones that succeeded or are pending. */
async function liveRefunds(stripe: Stripe, paymentIntent: string) {
	const listed = await stripe.refunds.list({ payment_intent: paymentIntent, limit: 100 });
	return listed.data.filter((r) => r.status === 'succeeded' || r.status === 'pending');
}

/** The paid payments of the subscription's latest invoice, with their payment intents. */
async function paidPayments(stripe: Stripe, s: Stripe.Subscription) {
	if (!s.latest_invoice) return [];
	const payments = await stripe.invoicePayments.list({
		invoice: idOf(s.latest_invoice),
		limit: 10
	});
	return payments.data.flatMap((p) => {
		const intent = p.payment.payment_intent;
		return p.status === 'paid' && intent
			? [{ paymentIntent: idOf(intent), paid: p.amount_paid }]
			: [];
	});
}

/** Whether money was refunded on the subscription's latest invoice. */
async function wasRefunded(stripe: Stripe, s: Stripe.Subscription): Promise<boolean> {
	for (const { paymentIntent } of await paidPayments(stripe, s)) {
		if ((await liveRefunds(stripe, paymentIntent)).length > 0) return true;
	}
	return false;
}

/**
 * Refunds what the subscription's latest invoice charged, once per payment: it refunds what the
 * payment's succeeded and pending refunds leave (the whole payment when there are none), and
 * each refund carries an idempotency key from the amount already refunded, so a retried webhook
 * or two deliveries at once never refund more. Returns the ids of the refunds that hold the
 * payment's money back.
 */
export async function refundLatestPayment(
	stripe: Stripe,
	s: Stripe.Subscription,
	reason: string
): Promise<string[]> {
	const ids: string[] = [];
	for (const { paymentIntent, paid } of await paidPayments(stripe, s)) {
		const existing = await liveRefunds(stripe, paymentIntent);
		ids.push(...existing.map((r) => r.id));
		const refunded = existing.reduce((sum, r) => sum + r.amount, 0);
		if (paid === null ? existing.length > 0 : paid <= refunded) continue;
		const refund = await stripe.refunds.create(
			{
				payment_intent: paymentIntent,
				// Without a refund the whole payment goes back; otherwise the rest of it.
				...(refunded > 0 && paid !== null ? { amount: paid - refunded } : {}),
				reason: 'requested_by_customer',
				metadata: { caderno_subscription: s.id, caderno_reason: reason }
			},
			{
				idempotencyKey:
					refunded > 0
						? `caderno-refund-${paymentIntent}-after-${refunded}`
						: `caderno-refund-${paymentIntent}`
			}
		);
		ids.push(refund.id);
	}
	return ids;
}

/**
 * A new team's Checkout creates its Stripe customer; the details the person gave go on it now,
 * as for the other checkouts, where the app puts them before Checkout starts.
 */
async function detailsToCustomer(stripe: Stripe, s: Stripe.Subscription): Promise<void> {
	const meta = s.metadata ?? {};
	if (!meta.caderno_billing_name || !meta.caderno_billing_country) return;
	const customer = await stripe.customers.retrieve(idOf(s.customer));
	if (customer.deleted) return;
	await upsertCustomer(customer.id, {
		name: meta.caderno_billing_name,
		email: customer.email ?? '',
		country: meta.caderno_billing_country,
		vatNumber: meta.caderno_billing_vat || undefined,
		locale: meta.caderno_locale === 'en' ? 'en' : 'pt-pt'
	});
}

/**
 * Starts the paid period a Checkout Session bought, from the metadata the app gave it: a
 * person's plan, a new team, or a team that was in its trial or lapsed. A checkout the app can
 * no longer apply (the account is gone, the person joined a team meanwhile, or another Stripe
 * subscription already runs the plan: a second tab, a second admin) is refunded and then
 * cancelled in Stripe, and logged as a warning. Refunding first means that a failure
 * leaves the subscription running, so Stripe's next delivery of the event tries both again.
 * Returns whether a period started, the checkout was refused, or the subscription is not one
 * the app started.
 */
async function startFromStripe(
	stripe: Stripe,
	s: Stripe.Subscription,
	now: Date
): Promise<'started' | 'refused' | 'none'> {
	const meta = s.metadata ?? {};
	const kind = meta.caderno_kind;
	if (!kind) {
		logger.warn({ subscription: s.id }, 'stripe: a subscription the app did not start');
		return 'none';
	}
	if (kind === 'team_new') await detailsToCustomer(stripe, s);
	const paid = await paidDetails(stripe, s);
	const link = { subscriptionId: s.id, periodEnd: stripePeriodEnd(s) };
	const refuse = async (reason: string) => {
		const refunds = await refundLatestPayment(stripe, s, reason);
		await cancelStripeNow(s.id);
		logger.warn(
			{ subscription: s.id, kind, reason, refunds },
			'stripe: a paid checkout could not be applied; it was refunded and cancelled'
		);
		return 'refused' as const;
	};
	if (!paid) return refuse('no_details');
	const stripePaid = { ...link, customerId: paid.customerId };
	const billing = { ...paid.billing, interval: paid.interval };
	try {
		if (kind === 'personal') {
			const accountId = meta.caderno_account ?? '';
			const plan = meta.caderno_plan ?? '';
			const [person] = await db.select({ id: user.id }).from(user).where(eq(user.id, accountId));
			if (!person) return refuse('account_gone');
			if (!checkoutPlans().includes(plan)) return refuse('plan_not_on_sale');
			await db.transaction(async (tx) => {
				await recordPaidCheckout(tx, accountId, {
					plan,
					...paid.billing,
					stripeCustomerId: paid.customerId
				});
				await startSubscription(accountId, plan, paid.interval, now, tx, link);
			});
			await sendFlowEmail(accountId, 'C5', { key: `C5:${s.id}` });
			return 'started';
		}
		if (kind === 'team_new') {
			await createTeam({
				creatorId: meta.caderno_creator ?? '',
				name: meta.caderno_team_name ?? '',
				trial: false,
				seats: paid.seats,
				billing,
				stripe: stripePaid
			});
			return 'started';
		}
		if (kind === 'team') {
			await activatePaidTeam(
				{
					teamId: meta.caderno_team ?? '',
					actorId: meta.caderno_actor ?? null,
					seats: paid.seats,
					billing,
					stripe: stripePaid
				},
				now
			);
			return 'started';
		}
	} catch (err) {
		if (err instanceof TeamError) return refuse(err.code);
		if (err instanceof AlreadySubscribed) return refuse('already_subscribed');
		throw err;
	}
	return refuse('unknown_kind');
}

/** Writes one team event of a paid team, by the system. */
async function teamEvent(ownerUserId: string, kind: 'payment_failed' | 'payment_recovered') {
	const [t] = await db.select({ id: team.id }).from(team).where(eq(team.ownerUserId, ownerUserId));
	if (t) await recordTeamEvent({ teamId: t.id, kind, actorId: null });
}

/**
 * Whether the open invoice's payment waits for the person's bank to confirm it (SCA). Stripe
 * sends nobody an email about it, so the app's failed-payment email and page say so.
 */
async function waitsForConfirmation(stripe: Stripe, invoiceId: string): Promise<boolean> {
	const payments = await stripe.invoicePayments.list({
		invoice: invoiceId,
		limit: 10,
		expand: ['data.payment.payment_intent']
	});
	return payments.data.some((p) => {
		const intent = p.payment.payment_intent;
		return typeof intent === 'object' && intent?.status === 'requires_action';
	});
}

async function applyStripeState(
	stripe: Stripe,
	row: Subscription,
	s: Stripe.Subscription,
	now: Date
): Promise<void> {
	const where = eq(subscription.stripeSubscriptionId, s.id);
	const isTeam = isTeamOwnerId(row.userId);
	switch (s.status) {
		case 'active':
		case 'trialing': {
			if (row.status === 'ended') {
				logger.warn({ subscription: s.id }, 'stripe: an ended plan is active in Stripe');
				return;
			}
			const cancelAtPeriodEnd = s.cancel_at_period_end || s.cancel_at !== null;
			const item = s.items.data[0];
			await db
				.update(subscription)
				.set({
					status: 'active',
					interval: item?.price.recurring?.interval === 'year' ? 'year' : 'month',
					periodEnd: stripePeriodEnd(s),
					cancelAtPeriodEnd,
					...(cancelAtPeriodEnd
						? row.cancelAtPeriodEnd
							? {}
							: { cancelledAt: now }
						: { cancelledAt: null }),
					paymentFailedAt: null,
					paymentUrl: null,
					paymentActionRequired: false,
					updatedAt: now
				})
				.where(where);
			if (isTeam) {
				if (row.status === 'past_due') await teamEvent(row.userId, 'payment_recovered');
				// Seats changed in the dashboard follow Stripe; the app's own changes already match.
				if (item?.quantity) {
					await db
						.update(team)
						.set({ seats: item.quantity, updatedAt: now })
						.where(eq(team.ownerUserId, row.userId));
				}
			}
			return;
		}
		case 'past_due':
		case 'unpaid': {
			if (row.status === 'ended') return;
			const invoice = typeof s.latest_invoice === 'object' ? s.latest_invoice : null;
			const open = invoice?.status === 'open' ? invoice : null;
			await db
				.update(subscription)
				.set({
					status: 'past_due',
					periodEnd: stripePeriodEnd(s),
					paymentFailedAt: row.status === 'past_due' ? (row.paymentFailedAt ?? now) : now,
					paymentUrl: open?.hosted_invoice_url ?? null,
					paymentActionRequired: open?.id ? await waitsForConfirmation(stripe, open.id) : false,
					updatedAt: now
				})
				.where(where);
			if (isTeam && row.status !== 'past_due') await teamEvent(row.userId, 'payment_failed');
			return;
		}
		case 'canceled': {
			if (row.status === 'ended') return;
			if (row.status === 'past_due' || s.cancellation_details?.reason === 'payment_failed') {
				const [current] = await db.select().from(subscription).where(where);
				await endAfterFailedPayment(current ?? row, now);
			} else {
				await endSubscription(row.userId, 'cancelled', now, row.cancelReason);
			}
			return;
		}
		default:
			return;
	}
}

/**
 * Checks the Stripe keys first at start, before the migrations and the start-up tasks: the key
 * and the webhook secret go together, so half a configuration applies nothing. A live key
 * never gets here: reading the variables refuses it (`parseStripeKey` in src/env.ts).
 */
export function checkStripeKeys(): void {
	if (Boolean(STRIPE_SECRET_KEY) !== Boolean(STRIPE_WEBHOOK_SECRET)) {
		throw new Error(
			'STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET go together: set both, or neither for simulated billing'
		);
	}
}

/**
 * Checks the plans sold through Stripe at start, once the settings are read: each needs an
 * amount and a product in PRICING_CONFIG. Warns when one has none.
 */
export function checkStripeConfig(): void {
	checkStripeKeys();
	if (!STRIPE_SECRET_KEY) return;
	const plans = [...checkoutPlans(), ...(teamCheckout() ? [TEAM_SUBSCRIPTION_PLAN] : [])];
	const missing = plans.filter((plan) => !pricingConfig()?.plans[plan]?.stripeProduct);
	if (missing.length) {
		logger.warn(
			{ plans: missing },
			'stripe: these plans have no amount or stripeProduct in PRICING_CONFIG; their checkout fails'
		);
	}
	logger.info('payments go through Stripe, in test mode');
}
