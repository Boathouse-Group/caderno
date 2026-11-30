import type Stripe from 'stripe';
import { isRedirect } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sentMails } from '../../../../tests/setup/mail';
import { createUser } from '../../../../tests/helpers/users';
import { GET as returnFromCheckout } from '../../../routes/stripe/checkout/+server';
import { db } from '#lib/server/db/index.ts';
import {
	billingProfile,
	subscription,
	team,
	teamMember,
	user,
	userPlan
} from '#lib/server/db/schema.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import { setPricingConfigForTests } from '#lib/server/site/pricing.ts';
import { text } from '#lib/server/emails/send.ts';
import { checkoutAction } from '#lib/server/teams/forms.ts';
import { checkoutTeam, stripeTeamCheckout } from '#lib/server/teams/teams.ts';
import { euVatValue, minorUnits, setStripeForTests, withStripeLock } from './stripe';
import {
	completeCheckout,
	handleStripeEvent,
	refundLatestPayment,
	subscriptionOfEvent
} from './stripe-sync';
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
	payment_settings?: { payment_method_types?: string[]; save_default_payment_method?: string };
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
const refunds: { id: string; payment_intent: string; amount: number; status: string }[] = [];
let cancelFails = 0;
/** What the customer paid on each paid invoice, in the smallest unit. */
const PAID = 1000;
/** How many of the next sets of the card-only payment settings fail. */
let keepFails = 0;
/** Every update of a subscription, the customers made and updated, and the Checkout Sessions. */
const updates: { id: string; params: Record<string, unknown> }[] = [];
const customersMade: Record<string, unknown>[] = [];
const customerEdits = new Map<string, Record<string, unknown>>();
const sessions: Record<string, unknown>[] = [];
/** The sessions the return from Checkout can retrieve, by id. */
const checkoutSessions = new Map<string, Record<string, unknown>>();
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
			const stored = subs.get(id)!;
			if (params.payment_settings) {
				if (keepFails > 0) {
					keepFails -= 1;
					throw new Error('Stripe is down');
				}
				cardsOnly.add(id);
				stored.payment_settings = params.payment_settings;
			}
			updates.push({ id, params });
			const items = params.items as { quantity?: number }[] | undefined;
			if (items?.[0]?.quantity) stored.items.data[0].quantity = items[0].quantity;
			if (typeof params.cancel_at_period_end === 'boolean') {
				stored.cancel_at_period_end = params.cancel_at_period_end;
			}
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
		create: (
			params: { payment_intent: string; amount?: number },
			opts: { idempotencyKey: string }
		) => {
			calls.push(
				`refund ${params.payment_intent} key ${opts.idempotencyKey}${params.amount ? ` amount ${params.amount}` : ''}`
			);
			const refund = {
				id: `re_${refunds.length + 1}`,
				payment_intent: params.payment_intent,
				amount: params.amount ?? PAID,
				status: 'succeeded'
			};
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
				email: 'ana@example.test',
				address: { country: 'PT' },
				metadata: { vat_number: 'PT123456789' },
				tax_ids: { data: [] },
				...customerEdits.get(id)
			}),
		create: (params: Record<string, unknown>) => {
			customersMade.push(params);
			return answer({ id: `cus_made_${customersMade.length}` });
		},
		update: (id: string, params: Record<string, unknown>) => {
			customerEdits.set(id, { ...customerEdits.get(id), ...params });
			return answer({ id });
		},
		listTaxIds: () => answer({ data: [] }),
		createTaxId: () => answer({}),
		deleteTaxId: () => answer({})
	},
	checkout: {
		sessions: {
			retrieve: (id: string) => answer(structuredClone(checkoutSessions.get(id)!)),
			create: (params: Record<string, unknown>) => {
				sessions.push(params);
				return answer({ url: 'https://checkout.stripe.com/c/pay/cs_test_fake' });
			}
		}
	},
	invoicePayments: {
		list: ({ invoice }: { invoice: string }) =>
			answer({
				data: [
					{
						status: invoice.startsWith('in_paid') ? 'paid' : 'open',
						amount_paid: invoice.startsWith('in_paid') ? PAID : 0,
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
	updates.length = 0;
	customersMade.length = 0;
	customerEdits.clear();
	sessions.length = 0;
	checkoutSessions.clear();
	keepFails = 0;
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

	it('takes back a cancellation at the period end in Stripe too when it switches to yearly', async () => {
		setPricingConfigForTests({
			currency: 'EUR',
			plans: { personal: { month: 2, year: 20, stripeProduct: 'prod_test' } }
		});
		const { userId, subId, sub } = await paidPerson('sub_yc');
		await cancelSubscription(userId, 'too_expensive');
		expect(sub.cancel_at_period_end).toBe(true);
		onUpdate = (_id, params) => {
			if (params.billing_cycle_anchor) {
				sub.items.data[0].price.recurring.interval = 'year';
				sub.items.data[0].current_period_end = Math.floor((Date.now() + 365 * DAY) / 1000);
			}
			return Promise.resolve();
		};
		expect(await switchToAnnual(userId, null)).toBe(true);
		expect(sub.cancel_at_period_end).toBe(false);
		await handleStripeEvent(event('customer.subscription.updated', { id: subId }));
		expect(await row(subId)).toMatchObject({ interval: 'year', cancelAtPeriodEnd: false });
	});
});

const delay = <T>(ms: number, value: T) =>
	new Promise<T>((resolve) => setTimeout(resolve, ms, value));
const teamBilling = { name: 'Acme Lda', country: 'PT' };

/** A paid team of `seats` seats that Stripe runs, and its creator, the admin. */
async function stripeTeam(prefix: string, seats: number) {
	const creatorId = await createUser();
	const sub = makeSub(
		`${prefix}_${Date.now()}`,
		{
			caderno_kind: 'team_new',
			caderno_creator: creatorId,
			caderno_team_name: `Equipa ${prefix}${Date.now()}`
		},
		seats
	);
	await handleStripeEvent(
		event('checkout.session.completed', { mode: 'subscription', subscription: sub.id })
	);
	const ownerId = (await row(sub.id)).userId;
	const [t] = await db.select().from(team).where(eq(team.ownerUserId, ownerId));
	return { creatorId, sub, ownerId, team: t };
}

async function addMembers(teamId: string, count: number) {
	for (let i = 0; i < count; i++) {
		await db.insert(teamMember).values({
			teamId,
			userId: await createUser(),
			role: 'member',
			mountName: `membro-${Date.now()}-${i}`
		});
	}
}

describe('a team checkout that outgrew its seats', () => {
	it('refunds and cancels it when more people joined than the seats bought', async () => {
		const { sub: created, ownerId, team: t, creatorId } = await stripeTeam('sub_sc', 3);
		await db
			.update(subscription)
			.set({ status: 'ended', endedAt: new Date(), endReason: 'payment_failed' })
			.where(eq(subscription.userId, ownerId));
		await db.update(team).set({ status: 'lapsed' }).where(eq(team.id, t.id));
		// Three people joined while the checkout was open: four members, two seats bought.
		await addMembers(t.id, 3);
		const second = makeSub(
			`sub_sd_${Date.now()}`,
			{ caderno_kind: 'team', caderno_team: t.id, caderno_actor: creatorId },
			2
		);
		second.latest_invoice = { id: 'in_paid_sd', status: 'paid', hosted_invoice_url: '' };
		calls.length = 0;
		await handleStripeEvent(invoiceEvent('invoice.paid', second.id));
		expect(calls).toEqual([
			'refund pi_in_paid_sd key caderno-refund-pi_in_paid_sd',
			`cancel ${second.id}`
		]);
		const [after] = await db.select().from(team).where(eq(team.id, t.id));
		expect(after).toMatchObject({ status: 'lapsed', seats: 3 });
		expect((await row(created.id)).status).toBe('ended');
		expect(await row(second.id)).toBeUndefined();
	});
});

describe('the seats of a paid team in Stripe', () => {
	it('change under the lock of the subscription, with no database lock held meanwhile', async () => {
		const { creatorId, sub, team: t } = await stripeTeam('sub_sl', 5);
		let during: { rowLocked: boolean; lock: string } | null = null;
		onUpdate = async (id, params) => {
			if (!params.items) return;
			const rowLocked = await db
				.transaction((tx) =>
					tx.execute(sql`select id from team where id = ${t.id} for update nowait`)
				)
				.then(
					() => false,
					() => true
				);
			const lock = await Promise.race([
				withStripeLock(id, () => Promise.resolve('free')),
				delay(300, 'held')
			]);
			during = { rowLocked, lock };
		};
		await checkoutTeam(creatorId, { seats: 7, billing: teamBilling });
		expect(during).toEqual({ rowLocked: false, lock: 'held' });
		const [after] = await db.select().from(team).where(eq(team.id, t.id));
		expect(after.seats).toBe(7);
		expect(sub.items.data[0].quantity).toBe(7);
	});

	it('go back in Stripe when people joined meanwhile and the seats no longer fit', async () => {
		const { creatorId, sub, team: t } = await stripeTeam('sub_sb', 5);
		onUpdate = async (_id, params) => {
			const items = params.items as { quantity: number }[] | undefined;
			if (items?.[0].quantity === 2) await addMembers(t.id, 2);
		};
		await expect(checkoutTeam(creatorId, { seats: 2, billing: teamBilling })).rejects.toMatchObject(
			{ code: 'seats' }
		);
		expect(sub.items.data[0].quantity).toBe(5);
		const [after] = await db.select().from(team).where(eq(team.id, t.id));
		expect(after.seats).toBe(5);
	});
});

describe('the Stripe customer of a new team checkout', () => {
	it('is not created before the payment, so a retried checkout leaves none behind', async () => {
		setPricingConfigForTests({
			currency: 'EUR',
			plans: { team: { month: 3, year: 30, stripeProduct: 'prod_team' } }
		});
		const creatorId = await createUser();
		const payer = { id: creatorId, email: `${creatorId}@example.test`, locale: 'pt-pt' as const };
		const input = {
			teamName: 'Equipa Nova',
			seats: 3,
			billing: { ...teamBilling, vatNumber: 'PT123456789', interval: 'month' as const }
		};
		await stripeTeamCheckout(payer, input);
		await stripeTeamCheckout(payer, input);
		expect(customersMade).toHaveLength(0);
		expect(sessions).toHaveLength(2);
		expect(sessions[0]).toMatchObject({ customer_email: payer.email });
		expect(sessions[0].customer).toBeUndefined();
	});

	it('gets the details of the checkout when the team is created', async () => {
		const creatorId = await createUser();
		const sub = makeSub(
			`sub_tcd_${Date.now()}`,
			{
				caderno_kind: 'team_new',
				caderno_creator: creatorId,
				caderno_team_name: `Equipa ${Date.now()}`,
				caderno_billing_name: 'Acme Lda',
				caderno_billing_country: 'PT',
				caderno_billing_vat: 'PT999999990',
				caderno_locale: 'pt-pt'
			},
			3
		);
		await handleStripeEvent(
			event('checkout.session.completed', { mode: 'subscription', subscription: sub.id })
		);
		expect(customerEdits.get(`cus_${sub.id}`)).toMatchObject({
			name: 'Acme Lda',
			address: { country: 'PT' },
			metadata: { vat_number: 'PT999999990' }
		});
		const [profile] = await db
			.select()
			.from(billingProfile)
			.where(eq(billingProfile.userId, (await row(sub.id)).userId));
		expect(profile).toMatchObject({ name: 'Acme Lda', country: 'PT', vatNumber: 'PT999999990' });
	});
});

describe('the team checkout form of a team whose payment failed', () => {
	it('answers with a message of its own when there is no open invoice to send the admin to', async () => {
		const { creatorId, sub } = await stripeTeam('sub_pf', 4);
		sub.status = 'past_due';
		await handleStripeEvent(invoiceEvent('invoice.payment_failed', sub.id));
		expect((await row(sub.id)).status).toBe('past_due');
		const body = new URLSearchParams({
			seats: '4',
			interval: 'month',
			name: 'Acme Lda',
			country: 'PT',
			vatNumber: ''
		});
		const request = new Request('http://localhost/settings/team', { method: 'POST', body });
		const locals = { user: { id: creatorId, email: `${creatorId}@example.test`, name: 'Admin' } };
		const result = (await checkoutAction({ request, locals } as never)) as {
			data: { form: { message?: unknown; errors: Record<string, unknown> } };
		};
		expect(result.data.form.message).toEqual({ kind: 'unavailable' });
		expect(result.data.form.errors.teamName).toBeUndefined();
	});
});

describe('the cards-only settings of a subscription', () => {
	it('are set on a later delivery when the first one failed after the plan started', async () => {
		const userId = await createUser();
		const subId = `sub_kc_${Date.now()}`;
		makeSub(subId, { caderno_kind: 'personal', caderno_account: userId, caderno_plan: 'personal' });
		const paid = invoiceEvent('invoice.paid', subId);
		keepFails = 1;
		await expect(handleStripeEvent(paid)).rejects.toThrow('Stripe is down');
		expect(cardsOnly.has(subId)).toBe(false);
		expect(await handleStripeEvent(paid)).toBe('handled');
		expect(cardsOnly.has(subId)).toBe(true);
		// Settings that already match are left alone.
		await handleStripeEvent(invoiceEvent('invoice.paid', subId));
		expect(updates.filter((u) => u.params.payment_settings)).toHaveLength(1);
	});
});

describe('the refund of a paid checkout that cannot be applied', () => {
	it('refunds only what is left of a payment already refunded in part, once', async () => {
		const s = makeSub(`sub_rp_${Date.now()}`, {});
		s.latest_invoice = { id: 'in_paid_rp', status: 'paid', hosted_invoice_url: '' };
		const pi = 'pi_in_paid_rp';
		refunds.push(
			{ id: 're_a', payment_intent: pi, amount: 300, status: 'succeeded' },
			{ id: 're_b', payment_intent: pi, amount: 200, status: 'pending' },
			{ id: 're_c', payment_intent: pi, amount: 400, status: 'failed' }
		);
		await refundLatestPayment(fake as unknown as Stripe, s as never, 'test');
		expect(calls).toEqual([`refund ${pi} key caderno-refund-${pi}-after-500 amount 500`]);
		// A retried event refunds nothing more.
		calls.length = 0;
		await refundLatestPayment(fake as unknown as Stripe, s as never, 'test');
		expect(calls).toEqual([]);
	});
});

describe('the return from Checkout', () => {
	async function returned(sessionId: string): Promise<string> {
		const url = new URL(`http://localhost/stripe/checkout?session_id=${sessionId}`);
		try {
			await returnFromCheckout({ url } as never);
		} catch (err) {
			if (isRedirect(err)) return err.location;
			throw err;
		}
		throw new Error('GET returned without a redirect');
	}

	function session(id: string, subscriptionId: string, kind: string) {
		checkoutSessions.set(id, {
			id,
			mode: 'subscription',
			status: 'complete',
			subscription: subscriptionId,
			metadata: { caderno_kind: kind }
		});
	}

	it('goes on to the page of what was bought when the plan started', async () => {
		const userId = await createUser();
		const subId = `sub_rc_${Date.now()}`;
		makeSub(subId, { caderno_kind: 'personal', caderno_account: userId, caderno_plan: 'personal' });
		session('cs_test_ok1', subId, 'personal');
		expect(await returned('cs_test_ok1')).toBe('/settings/plan');
	});

	it('tells a person who has just paid that the plan follows, when the work failed', async () => {
		const userId = await createUser();
		const subId = `sub_rf_${Date.now()}`;
		makeSub(subId, { caderno_kind: 'personal', caderno_account: userId, caderno_plan: 'personal' });
		session('cs_test_fail1', subId, 'personal');
		keepFails = 1;
		expect(await returned('cs_test_fail1')).toBe('/settings/plan?payment=pending');

		const creatorId = await createUser();
		const teamSub = makeSub(`sub_rg_${Date.now()}`, {
			caderno_kind: 'team_new',
			caderno_creator: creatorId,
			caderno_team_name: `Equipa ${Date.now()}`
		});
		session('cs_test_fail2', teamSub.id, 'team_new');
		keepFails = 1;
		expect(await returned('cs_test_fail2')).toBe('/settings/team?payment=pending');
	});

	it('tells the person when the payment was refunded, whichever of the two ran first', async () => {
		const subId = `sub_rr_${Date.now()}`;
		const sub = makeSub(subId, {
			caderno_kind: 'personal',
			caderno_account: 'gone',
			caderno_plan: 'personal'
		});
		sub.latest_invoice = { id: 'in_paid_rr', status: 'paid', hosted_invoice_url: '' };
		session('cs_test_ref1', subId, 'personal');
		expect(await returned('cs_test_ref1')).toBe('/settings/plan?payment=refused');
		// The webhook ran first: the return finds the subscription cancelled and refunded.
		expect(await returned('cs_test_ref1')).toBe('/settings/plan?payment=refused');
		expect(refunds).toHaveLength(1);
	});

	it('does not say refunded for a subscription cancelled without a refund', async () => {
		const subId = `sub_rn_${Date.now()}`;
		const sub = makeSub(subId, { caderno_kind: 'personal', caderno_account: 'gone' });
		sub.status = 'canceled';
		sub.latest_invoice = { id: 'in_paid_rn', status: 'paid', hosted_invoice_url: '' };
		session('cs_test_none1', subId, 'personal');
		expect(await completeCheckout('cs_test_none1')).toMatchObject({ outcome: 'done' });
	});
});

describe('VAT numbers for Stripe', () => {
	it('keeps the prefix of the country and adds it only when it is missing', () => {
		expect(euVatValue('PT', 'PT 123 456 789')).toBe('PT123456789');
		expect(euVatValue('PT', '123.456.789')).toBe('PT123456789');
		expect(euVatValue('GR', 'EL123456789')).toBe('EL123456789');
		expect(euVatValue('GR', 'GR123456789')).toBe('EL123456789');
		expect(euVatValue('GR', '123456789')).toBe('EL123456789');
		// A French key can start with letters: they are not a country prefix.
		expect(euVatValue('FR', 'AB123456789')).toBe('FRAB123456789');
		expect(euVatValue('FR', 'fr12345678901')).toBe('FR12345678901');
		// A French key that looks like another country's prefix is still a key: two characters, nine digits.
		expect(euVatValue('FR', 'DE123456789')).toBe('FRDE123456789');
		expect(euVatValue('FR', '12123456789')).toBe('FR12123456789');
	});

	it('keeps the prefix of another member state, as the customer wrote it', () => {
		expect(euVatValue('PT', 'ESB12345678')).toBe('ESB12345678');
		expect(euVatValue('PT', 'es b123 45678')).toBe('ESB12345678');
		expect(euVatValue('ES', 'B12345678')).toBe('ESB12345678');
		expect(euVatValue('DE', 'FR12345678901')).toBe('FR12345678901');
		expect(euVatValue('PT', 'GR123456789')).toBe('EL123456789');
	});
});
