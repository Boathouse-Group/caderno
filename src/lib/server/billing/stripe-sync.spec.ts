import type Stripe from 'stripe';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sentMails } from '../../../../tests/setup/mail';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { billingProfile, subscription, team, user, userPlan } from '#lib/server/db/schema.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import { setPricingConfigForTests } from '#lib/server/site/pricing.ts';
import { text } from '#lib/server/emails/send.ts';
import { euVatValue, minorUnits, setStripeForTests } from './stripe';
import { handleStripeEvent, refundLatestPayment, subscriptionOfEvent } from './stripe-sync';
import { cancelSubscription, runBillingTick, switchToAnnual } from './subscription';

const DAY = 24 * 3600_000;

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
	plans: { free: { ...unlimited, checkout: false }, personal: { ...unlimited, checkout: true } },
	teams: { memberPlan: 'personal', minSeats: 1, maxSeats: null, checkout: true }
};

type FakeSub = {
	id: string;
	status: Stripe.Subscription.Status;
	customer: string;
	metadata: Record<string, string>;
	cancel_at_period_end: boolean;
	cancel_at: number | null;
	cancellation_details: { reason: string | null } | null;
	latest_invoice: { id: string; status: string; hosted_invoice_url: string } | null;
	items: {
		data: {
			id: string;
			quantity: number;
			current_period_end: number;
			price: { recurring: { interval: 'month' | 'year' } };
		}[];
	};
};

/** A Stripe client that answers from these objects, and records what the app asked it. */
const subs = new Map<string, FakeSub>();
let requiresAction = false;
const calls: string[] = [];
/** Subscriptions the app set to cards only. */
const cardsOnly = new Set<string>();
/** Refunds made, and how many of the next cancellations fail. */
const refunds: { id: string; payment_intent: string }[] = [];
let cancelFails = 0;
/** How many of the next voids of an invoice fail. */
let voidFails = 0;
/** Runs inside a call to Stripe, after Stripe changed the subscription and before it answers. */
let onUpdate: ((id: string, params: Record<string, unknown>) => Promise<void>) | null = null;
let onCancel: ((id: string) => Promise<void>) | null = null;
const answer = <T>(value: T) => Promise.resolve(value);
const fake = {
	subscriptions: {
		retrieve: (id: string) => answer(structuredClone(subs.get(id)!)),
		update: async (id: string, params: Record<string, unknown>) => {
			if (params.payment_settings) cardsOnly.add(id);
			await onUpdate?.(id, params);
			return subs.get(id);
		},
		cancel: async (id: string) => {
			if (cancelFails > 0) {
				cancelFails -= 1;
				throw new Error('Stripe is down');
			}
			calls.push(`cancel ${id}`);
			subs.get(id)!.status = 'canceled';
			await onCancel?.(id);
			return subs.get(id);
		}
	},
	refunds: {
		list: ({ payment_intent }: { payment_intent: string }) =>
			answer({ data: refunds.filter((r) => r.payment_intent === payment_intent) }),
		create: (params: { payment_intent: string }, opts: { idempotencyKey: string }) => {
			calls.push(`refund ${params.payment_intent} key ${opts.idempotencyKey}`);
			const refund = { id: `re_${refunds.length + 1}`, payment_intent: params.payment_intent };
			refunds.push(refund);
			return answer(refund);
		}
	},
	customers: {
		retrieve: (id: string) =>
			answer({
				id,
				deleted: false,
				name: 'Ana Lda',
				address: { country: 'PT' },
				metadata: { vat_number: 'PT123456789' },
				tax_ids: { data: [] }
			})
	},
	invoicePayments: {
		list: ({ invoice }: { invoice: string }) =>
			answer({
				data: [
					{
						status: invoice.startsWith('in_paid') ? 'paid' : 'open',
						payment: {
							payment_intent: {
								id: `pi_${invoice}`,
								status: requiresAction ? 'requires_action' : 'requires_payment_method'
							}
						}
					}
				]
			})
	},
	invoices: {
		retrieve: (id: string) => answer({ id, status: id.startsWith('in_paid') ? 'paid' : 'open' }),
		voidInvoice: (id: string) => {
			if (voidFails > 0) {
				voidFails -= 1;
				return Promise.reject(new Error('Stripe is down'));
			}
			calls.push(`void ${id}`);
			return answer({ id });
		}
	}
};

function makeSub(id: string, metadata: Record<string, string>, quantity = 1): FakeSub {
	const sub: FakeSub = {
		id,
		status: 'active',
		customer: `cus_${id}`,
		metadata,
		cancel_at_period_end: false,
		cancel_at: null,
		cancellation_details: null,
		latest_invoice: null,
		items: {
			data: [
				{
					id: 'si_1',
					quantity,
					current_period_end: Math.floor((Date.now() + 30 * DAY) / 1000),
					price: { recurring: { interval: 'month' } }
				}
			]
		}
	};
	subs.set(id, sub);
	return sub;
}

let eventCount = 0;
function event(type: string, object: object): Stripe.Event {
	eventCount += 1;
	return {
		id: `evt_${Date.now()}_${eventCount}`,
		type,
		data: { object }
	} as unknown as Stripe.Event;
}

function invoiceEvent(type: string, subId: string): Stripe.Event {
	return event(type, { parent: { subscription_details: { subscription: subId } } });
}

async function row(subId: string) {
	const [r] = await db
		.select()
		.from(subscription)
		.where(eq(subscription.stripeSubscriptionId, subId));
	return r;
}

beforeEach(() => {
	sentMails.length = 0;
	calls.length = 0;
	refunds.length = 0;
	cancelFails = 0;
	voidFails = 0;
	onUpdate = null;
	onCancel = null;
	requiresAction = false;
	setPlansConfigForTests(config);
	setPricingConfigForTests(null);
	setStripeForTests(fake as unknown as Stripe);
});
afterEach(() => {
	setPlansConfigForTests(undefined);
	setPricingConfigForTests(undefined);
	setStripeForTests(undefined);
});

describe('Stripe helpers', () => {
	it('gives amounts in the smallest unit and VAT numbers with their prefix', () => {
		expect(minorUnits(4.5, 'EUR')).toBe(450);
		expect(minorUnits(500, 'JPY')).toBe(500);
		expect(euVatValue('PT', '123 456 789')).toBe('PT123456789');
		expect(euVatValue('GR', '123456789')).toBe('EL123456789');
		expect(euVatValue('US', '123')).toBeNull();
	});

	it('finds the subscription of each event it handles', () => {
		expect(subscriptionOfEvent(invoiceEvent('invoice.paid', 'sub_a'))).toBe('sub_a');
		expect(
			subscriptionOfEvent(
				event('checkout.session.completed', { mode: 'subscription', subscription: 'sub_b' })
			)
		).toBe('sub_b');
		expect(subscriptionOfEvent(event('customer.subscription.updated', { id: 'sub_c' }))).toBe(
			'sub_c'
		);
		expect(subscriptionOfEvent(event('charge.succeeded', {}))).toBeNull();
	});

	it('asks for the confirmation of a payment, which may be the first one or a seat change', () => {
		const first = (key: string, plan: string, locale: 'en' | 'pt-pt') =>
			text(key, { plan, date: '1/12' }, locale).split('\n')[0];
		expect(first('email_d3_confirm_body', 'Pessoal', 'pt-pt')).toBe(
			'O teu banco pede-te que confirmes o pagamento do plano Pessoal.'
		);
		expect(first('email_d3_confirm_body', 'Personal', 'en')).toBe(
			'Your bank asks you to confirm the payment of the Personal plan.'
		);
		expect(first('email_d3t_confirm_body', '', 'pt-pt')).toBe(
			'O banco pede a confirmação do pagamento do plano de equipa.'
		);
		expect(first('email_d3t_confirm_body', '', 'en')).toBe(
			'The bank asks for a confirmation of the payment of the team plan.'
		);
	});
});

describe('Stripe webhooks write the billing states', () => {
	it('starts a personal plan once, and a repeated event changes nothing', async () => {
		const userId = await createUser();
		const subId = `sub_p_${Date.now()}`;
		makeSub(subId, { caderno_kind: 'personal', caderno_account: userId, caderno_plan: 'personal' });
		const paid = invoiceEvent('invoice.paid', subId);
		expect(await handleStripeEvent(paid)).toBe('handled');
		expect(await handleStripeEvent(paid)).toBe('repeated');
		// Another event for the same subscription finds the row and starts nothing again.
		await handleStripeEvent(
			event('checkout.session.completed', { mode: 'subscription', subscription: subId })
		);
		const r = await row(subId);
		expect(r.status).toBe('active');
		expect(r.userId).toBe(userId);
		expect(cardsOnly.has(subId)).toBe(true);
		const [plan] = await db.select().from(userPlan).where(eq(userPlan.userId, userId));
		expect(plan.plan).toBe('personal');
		const [profile] = await db
			.select()
			.from(billingProfile)
			.where(eq(billingProfile.userId, userId));
		expect(profile).toMatchObject({
			name: 'Ana Lda',
			country: 'PT',
			stripeCustomerId: `cus_${subId}`
		});
		// C5, the plan's welcome, once.
		expect(sentMails).toHaveLength(1);
	});

	it('maps a failed payment that needs the bank, its recovery, and day 14', async () => {
		const userId = await createUser();
		const subId = `sub_f_${Date.now()}`;
		const sub = makeSub(subId, {
			caderno_kind: 'personal',
			caderno_account: userId,
			caderno_plan: 'personal'
		});
		await handleStripeEvent(invoiceEvent('invoice.paid', subId));

		// The renewal waits for the bank's confirmation (SCA).
		sub.status = 'past_due';
		sub.latest_invoice = {
			id: 'in_1',
			status: 'open',
			hosted_invoice_url: 'https://invoice.stripe.com/i/x'
		};
		requiresAction = true;
		await handleStripeEvent(invoiceEvent('invoice.payment_action_required', subId));
		let r = await row(subId);
		expect(r).toMatchObject({
			status: 'past_due',
			paymentActionRequired: true,
			paymentUrl: 'https://invoice.stripe.com/i/x'
		});
		sentMails.length = 0;
		await runBillingTick(new Date(r.paymentFailedAt!.getTime() + 60_000), userId);
		expect(sentMails).toHaveLength(1);
		expect(sentMails[0].text).toContain('https://invoice.stripe.com/i/x');
		expect(sentMails[0].subject).toMatch(/Confirm|Confirma/);

		// Paid on Stripe's page: active again, the failure cleared.
		sub.status = 'active';
		sub.latest_invoice = null;
		await handleStripeEvent(invoiceEvent('invoice.paid', subId));
		r = await row(subId);
		expect(r).toMatchObject({ status: 'active', paymentFailedAt: null, paymentUrl: null });

		// A card that declines, then 14 days without payment: cancelled in Stripe, free plan here.
		sub.status = 'past_due';
		sub.latest_invoice = {
			id: 'in_2',
			status: 'open',
			hosted_invoice_url: 'https://invoice.stripe.com/i/y'
		};
		requiresAction = false;
		await handleStripeEvent(invoiceEvent('invoice.payment_failed', subId));
		r = await row(subId);
		expect(r.paymentActionRequired).toBe(false);
		await runBillingTick(new Date(r.paymentFailedAt!.getTime() + 14 * DAY + 60_000), userId);
		expect(calls).toEqual([`cancel ${subId}`, 'void in_2']);
		r = await row(subId);
		expect(r).toMatchObject({ status: 'ended', endReason: 'payment_failed' });
		const [plan] = await db.select().from(userPlan).where(eq(userPlan.userId, userId));
		expect(plan.plan).toBe('free');

		// Stripe's own cancellation event arrives later and changes nothing.
		await handleStripeEvent(event('customer.subscription.deleted', { id: subId }));
		expect((await row(subId)).endReason).toBe('payment_failed');
	});

	it('ends a plan cancelled at the end of its period, and never renews it on its own', async () => {
		const userId = await createUser();
		const subId = `sub_c_${Date.now()}`;
		const sub = makeSub(subId, {
			caderno_kind: 'personal',
			caderno_account: userId,
			caderno_plan: 'personal'
		});
		await handleStripeEvent(invoiceEvent('invoice.paid', subId));
		// The billing clock leaves a Stripe period alone, even past its end.
		const end = (await row(subId)).periodEnd;
		await runBillingTick(new Date(end.getTime() + DAY), userId);
		expect((await row(subId)).periodEnd).toEqual(end);

		sub.cancel_at_period_end = true;
		await handleStripeEvent(event('customer.subscription.updated', { id: subId }));
		expect((await row(subId)).cancelAtPeriodEnd).toBe(true);
		sub.status = 'canceled';
		await handleStripeEvent(event('customer.subscription.deleted', { id: subId }));
		expect(await row(subId)).toMatchObject({ status: 'ended', endReason: 'cancelled' });
	});

	it('creates a paid team from its checkout, and follows a change of seats', async () => {
		const creatorId = await createUser();
		const subId = `sub_t_${Date.now()}`;
		const sub = makeSub(
			subId,
			{
				caderno_kind: 'team_new',
				caderno_creator: creatorId,
				caderno_team_name: `Equipa ${subId}`
			},
			5
		);
		await handleStripeEvent(
			event('checkout.session.completed', { mode: 'subscription', subscription: subId })
		);
		const r = await row(subId);
		const [t] = await db.select().from(team).where(eq(team.ownerUserId, r.userId));
		expect(t).toMatchObject({ status: 'active', seats: 5 });
		expect(r.plan).toBe('team');

		sub.items.data[0].quantity = 7;
		await handleStripeEvent(event('customer.subscription.updated', { id: subId }));
		const [after] = await db.select().from(team).where(eq(team.id, t.id));
		expect(after.seats).toBe(7);
	});

	it('refunds and cancels a checkout it cannot apply, once, even when Stripe fails midway', async () => {
		const subId = `sub_x_${Date.now()}`;
		const sub = makeSub(subId, {
			caderno_kind: 'personal',
			caderno_account: 'gone',
			caderno_plan: 'personal'
		});
		sub.latest_invoice = { id: 'in_paid_1', status: 'paid', hosted_invoice_url: '' };
		const paid = invoiceEvent('invoice.paid', subId);
		// The cancellation fails after the refund: the event fails, so Stripe sends it again.
		cancelFails = 1;
		await expect(handleStripeEvent(paid)).rejects.toThrow('Stripe is down');
		expect(calls).toEqual(['refund pi_in_paid_1 key caderno-refund-pi_in_paid_1']);
		// The next delivery refunds nothing more and cancels.
		expect(await handleStripeEvent(paid)).toBe('handled');
		expect(calls).toEqual([
			'refund pi_in_paid_1 key caderno-refund-pi_in_paid_1',
			`cancel ${subId}`
		]);
		expect(refunds).toHaveLength(1);
		// Later events find a cancelled subscription and do nothing.
		await handleStripeEvent(event('customer.subscription.deleted', { id: subId }));
		expect(refunds).toHaveLength(1);
		expect(await row(subId)).toBeUndefined();
		expect(await db.select().from(user).where(eq(user.id, 'gone'))).toHaveLength(0);
	});

	it('refunds nothing when the latest invoice was not paid', async () => {
		const s = makeSub(`sub_u_${Date.now()}`, {});
		s.latest_invoice = { id: 'in_open_1', status: 'open', hosted_invoice_url: '' };
		expect(await refundLatestPayment(fake as unknown as Stripe, s as never, 'test')).toEqual([]);
		expect(refunds).toHaveLength(0);
	});
});

/** Waits for `p` for at most `ms`; a webhook that waits for the lock is still running after. */
function settleWithin(p: Promise<unknown>, ms: number): Promise<unknown> {
	return Promise.race([p, new Promise((resolve) => setTimeout(resolve, ms))]);
}

/** The emails sent, by id. */
const kinds = () => sentMails.map((m) => (m as { kind?: string }).kind);

/** A person with a paid personal plan that Stripe runs. */
async function paidPerson(prefix: string) {
	const userId = await createUser();
	const subId = `${prefix}_${Date.now()}`;
	const sub = makeSub(subId, {
		caderno_kind: 'personal',
		caderno_account: userId,
		caderno_plan: 'personal'
	});
	await handleStripeEvent(invoiceEvent('invoice.paid', subId));
	sentMails.length = 0;
	return { userId, subId, sub };
}

describe('the lock on a Stripe subscription', () => {
	it('lets more syncs run at once than the database pool has connections', async () => {
		const ids: string[] = [];
		for (let i = 0; i < 12; i++) {
			const userId = await createUser();
			const id = `sub_many_${Date.now()}_${i}`;
			makeSub(id, { caderno_kind: 'personal', caderno_account: userId, caderno_plan: 'personal' });
			ids.push(id);
		}
		const all = Promise.all(ids.map((id) => handleStripeEvent(invoiceEvent('invoice.paid', id))));
		const timedOut = new Promise((resolve) => setTimeout(() => resolve('timed out'), 15_000));
		expect(await Promise.race([all.then(() => 'done'), timedOut])).toBe('done');
		for (const id of ids) expect((await row(id)).status).toBe('active');
	}, 20_000);

	it('starts a subscription once when two of its events arrive at once', async () => {
		const userId = await createUser();
		const subId = `sub_twice_${Date.now()}`;
		makeSub(subId, { caderno_kind: 'personal', caderno_account: userId, caderno_plan: 'personal' });
		await Promise.all([
			handleStripeEvent(invoiceEvent('invoice.paid', subId)),
			handleStripeEvent(
				event('checkout.session.completed', { mode: 'subscription', subscription: subId })
			)
		]);
		expect((await row(subId)).status).toBe('active');
		// C5, the plan's welcome, once.
		expect(sentMails).toHaveLength(1);
	});
});

describe('one running Stripe subscription per account or team', () => {
	it('refunds and cancels a second paid checkout of a person, and keeps the first', async () => {
		const { userId, subId } = await paidPerson('sub_first');
		const second = makeSub(`sub_second_${Date.now()}`, {
			caderno_kind: 'personal',
			caderno_account: userId,
			caderno_plan: 'personal'
		});
		second.latest_invoice = { id: 'in_paid_second', status: 'paid', hosted_invoice_url: '' };
		calls.length = 0;
		await handleStripeEvent(invoiceEvent('invoice.paid', second.id));
		const [r] = await db.select().from(subscription).where(eq(subscription.userId, userId));
		expect(r).toMatchObject({ status: 'active', stripeSubscriptionId: subId });
		expect(calls).toEqual([
			'refund pi_in_paid_second key caderno-refund-pi_in_paid_second',
			`cancel ${second.id}`
		]);
		// A later delivery refunds nothing more.
		await handleStripeEvent(invoiceEvent('invoice.paid', second.id));
		expect(refunds).toHaveLength(1);
		expect(sentMails).toHaveLength(0);
	});

	it('refunds and cancels a second paid checkout of the same lapsed team', async () => {
		const creatorId = await createUser();
		const created = makeSub(
			`sub_tc_${Date.now()}`,
			{
				caderno_kind: 'team_new',
				caderno_creator: creatorId,
				caderno_team_name: `Equipa ${Date.now()}`
			},
			3
		);
		await handleStripeEvent(
			event('checkout.session.completed', { mode: 'subscription', subscription: created.id })
		);
		const owner = (await row(created.id)).userId;
		const [t] = await db.select().from(team).where(eq(team.ownerUserId, owner));
		// The team lapsed after a failed payment.
		await db
			.update(subscription)
			.set({ status: 'ended', endedAt: new Date(), endReason: 'payment_failed' })
			.where(eq(subscription.userId, owner));
		await db.update(team).set({ status: 'lapsed' }).where(eq(team.id, t.id));

		// Two admins pay for it, in two tabs.
		const meta = { caderno_kind: 'team', caderno_team: t.id, caderno_actor: creatorId };
		const first = makeSub(`sub_ta_${Date.now()}`, meta, 4);
		const second = makeSub(`sub_tb_${Date.now()}`, meta, 5);
		second.latest_invoice = { id: 'in_paid_tb', status: 'paid', hosted_invoice_url: '' };
		await handleStripeEvent(invoiceEvent('invoice.paid', first.id));
		calls.length = 0;
		await handleStripeEvent(invoiceEvent('invoice.paid', second.id));

		const [r] = await db.select().from(subscription).where(eq(subscription.userId, owner));
		expect(r).toMatchObject({ status: 'active', stripeSubscriptionId: first.id });
		const [after] = await db.select().from(team).where(eq(team.id, t.id));
		expect(after).toMatchObject({ status: 'active', seats: 4 });
		expect(calls).toEqual([
			'refund pi_in_paid_tb key caderno-refund-pi_in_paid_tb',
			`cancel ${second.id}`
		]);
	});
});

describe("the person's own changes while Stripe's events arrive", () => {
	async function pastDuePerson(prefix: string) {
		const p = await paidPerson(prefix);
		p.sub.status = 'past_due';
		p.sub.latest_invoice = {
			id: `in_open_${p.subId}`,
			status: 'open',
			hosted_invoice_url: 'https://invoice.stripe.com/i/z'
		};
		await handleStripeEvent(invoiceEvent('invoice.payment_failed', p.subId));
		sentMails.length = 0;
		return p;
	}

	it("ends a cancelled past-due plan once, with one email, when Stripe's event comes meanwhile", async () => {
		const { userId, subId } = await pastDuePerson('sub_pd');
		let webhook: Promise<unknown> = Promise.resolve();
		onCancel = async (id) => {
			webhook = handleStripeEvent(event('customer.subscription.deleted', { id }));
			await settleWithin(webhook, 300);
		};
		await cancelSubscription(userId, 'too_expensive');
		await webhook;
		expect(await row(subId)).toMatchObject({
			status: 'ended',
			endReason: 'cancelled',
			cancelReason: 'too_expensive'
		});
		// D7, the cancellation; no D6.
		expect(kinds()).toEqual(['D7']);
	});

	it('ends a cancelled past-due plan as cancelled when voiding its invoice fails', async () => {
		const { userId, subId } = await pastDuePerson('sub_pv');
		voidFails = 1;
		await cancelSubscription(userId, 'other');
		await handleStripeEvent(event('customer.subscription.deleted', { id: subId }));
		expect(await row(subId)).toMatchObject({ status: 'ended', endReason: 'cancelled' });
		expect(kinds()).toEqual(['D7']);
	});

	it("keeps the reason of a cancellation when Stripe's event comes first", async () => {
		const { userId, subId, sub } = await paidPerson('sub_cr');
		let webhook: Promise<unknown> = Promise.resolve();
		onUpdate = async (id, params) => {
			if (params.cancel_at_period_end !== true) return;
			sub.cancel_at_period_end = true;
			webhook = handleStripeEvent(event('customer.subscription.updated', { id }));
			await settleWithin(webhook, 300);
		};
		await cancelSubscription(userId, 'too_expensive');
		await webhook;
		expect(await row(subId)).toMatchObject({
			status: 'active',
			cancelAtPeriodEnd: true,
			cancelReason: 'too_expensive'
		});
	});

	it("switches to yearly billing, with its reason, when Stripe's event comes first", async () => {
		setPricingConfigForTests({
			currency: 'EUR',
			plans: { personal: { month: 2, year: 20, stripeProduct: 'prod_test' } }
		});
		const { userId, subId, sub } = await paidPerson('sub_yr');
		let webhook: Promise<unknown> = Promise.resolve();
		onUpdate = async (id, params) => {
			if (!params.billing_cycle_anchor) return;
			sub.items.data[0].price.recurring.interval = 'year';
			sub.items.data[0].current_period_end = Math.floor((Date.now() + 365 * DAY) / 1000);
			webhook = handleStripeEvent(event('customer.subscription.updated', { id }));
			await settleWithin(webhook, 300);
		};
		expect(await switchToAnnual(userId, 'too_expensive')).toBe(true);
		await webhook;
		expect(await row(subId)).toMatchObject({ interval: 'year', cancelReason: 'too_expensive' });
	});
});
