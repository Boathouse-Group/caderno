/**
 * The calls the app makes to Stripe Billing (decision 0129). Stripe runs the subscriptions:
 * renewals, payment retries, the bank's confirmation (SCA) and the proration of seat changes.
 * The app keeps its own `subscription` states and emails (flow D), which Stripe's webhooks
 * write (`stripe-sync.ts`). Amounts come from PRICING_CONFIG and go inline as `price_data`, so
 * no price lives in Stripe or in this repository; only the product of each plan is configured.
 *
 * Without STRIPE_SECRET_KEY there is no client, and billing is simulated as before.
 */
import { createHash } from 'node:crypto';
import Stripe from 'stripe';
import { ORIGIN, STRIPE_SECRET_KEY } from '$app/env/private';
import { withAdvisoryLock } from '#lib/server/db/index.ts';
import { logger } from '#lib/server/logger.ts';
import { pricingConfig } from '#lib/server/site/pricing.ts';
import { cancelSubscriptionNow, STRIPE_API_VERSION } from '../../../../scripts/stripe-cancel.ts';

/** The other sites an action may redirect to: Stripe Checkout and Stripe's invoice pages. */
export const STRIPE_PAGES = {
	external: ['https://checkout.stripe.com', 'https://invoice.stripe.com']
};

export { STRIPE_API_VERSION };

let client: Stripe | undefined;
let override: Stripe | null | undefined;

/** The Stripe client, or null where billing is simulated. */
export function stripeClient(): Stripe | null {
	if (override !== undefined) return override;
	if (!STRIPE_SECRET_KEY) return null;
	client ??= new Stripe(STRIPE_SECRET_KEY, {
		apiVersion: STRIPE_API_VERSION,
		maxNetworkRetries: 2
	});
	return client;
}

/** Tests only: replaces the client (null: simulated billing; undefined: back to the key). */
export function setStripeForTests(stripe: Stripe | null | undefined): void {
	override = stripe;
}

/** Whether checkouts and renewals go through Stripe. */
export function stripeEnabled(): boolean {
	return stripeClient() !== null;
}

function requireStripe(): Stripe {
	const stripe = stripeClient();
	if (!stripe) throw new Error('Stripe is not configured');
	return stripe;
}

/** The first key of the lock on one Stripe subscription; the second comes from its id. */
const STRIPE_LOCK_ID = 7_100_429;

/**
 * Runs `fn` while holding a lock on one Stripe subscription, so a webhook, the return from
 * Checkout, the billing clock and the person's own changes never change the same subscription
 * at once. Inside, the app reads the subscription from Stripe and then writes, so the state it
 * writes is never older than one already written. The lock lives on a connection of its own
 * (`withAdvisoryLock`), so `fn` queries through `db` freely and no transaction stays open
 * while Stripe answers. Never call it inside another `withStripeLock`.
 */
export async function withStripeLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
	const second = createHash('sha256').update(key).digest().readInt32BE(0);
	return withAdvisoryLock(STRIPE_LOCK_ID, second, fn);
}

/** An amount in the currency's smallest unit, as Stripe takes it (cents for EUR). */
export function minorUnits(amount: number, currency: string): number {
	const digits =
		new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
			.maximumFractionDigits ?? 2;
	return Math.round(amount * 10 ** digits);
}

export interface PriceData {
	currency: string;
	product: string;
	unit_amount: number;
	recurring: { interval: 'month' | 'year' };
}

/**
 * The inline price of one unit of a plan (for `team`, one seat) for one billing period, from
 * PRICING_CONFIG, or null when the plan has no amount or no Stripe product there.
 */
export function stripePriceData(plan: string, interval: 'month' | 'year'): PriceData | null {
	const config = pricingConfig();
	const entry = config?.plans[plan];
	if (!config || !entry?.stripeProduct) return null;
	return {
		currency: config.currency.toLowerCase(),
		product: entry.stripeProduct,
		unit_amount: minorUnits(entry[interval], config.currency),
		recurring: { interval }
	};
}

/** The end of a subscription's current period (all of its items share it). */
export function stripePeriodEnd(sub: Stripe.Subscription): Date {
	const item = sub.items.data[0];
	if (!item) throw new Error(`Stripe subscription ${sub.id} has no items`);
	return new Date(item.current_period_end * 1000);
}

/** EU member states, whose VAT numbers Stripe keeps as `eu_vat` tax IDs. */
const EU_COUNTRIES = new Set(
	'AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' ')
);

/** The VAT prefixes of the member states: the country codes, with EL for Greece. */
const EU_VAT_PREFIXES = new Set([...EU_COUNTRIES].map((c) => (c === 'GR' ? 'EL' : c)));

/**
 * A VAT number with its country prefix, as Stripe's `eu_vat` wants it. A number that starts with
 * any member state's prefix keeps it (GR, Greece's ISO code, becomes EL); otherwise the country's
 * prefix is added (EL for Greece). A French key is two characters then nine digits (11 in all),
 * and its letters can look like a prefix: a number for FR with that shape has no prefix yet, and
 * gets FR.
 */
export function euVatValue(country: string, vatNumber: string): string | null {
	if (!EU_COUNTRIES.has(country)) return null;
	const compact = vatNumber.replace(/[\s.-]/g, '').toUpperCase();
	const frenchKey = country === 'FR' && /^[A-Z0-9]{2}\d{9}$/.test(compact);
	const start = compact.slice(0, 2);
	if (!frenchKey && (EU_VAT_PREFIXES.has(start) || start === 'GR')) {
		return `${start === 'GR' ? 'EL' : start}${compact.slice(2)}`;
	}
	return `${country === 'GR' ? 'EL' : country}${compact}`;
}

export interface CustomerDetails {
	name: string;
	email: string;
	/** Two-letter country code. */
	country: string;
	vatNumber?: string;
	locale: 'en' | 'pt-pt';
}

/**
 * Creates or updates the Stripe customer of an account with the checkout's details: the name,
 * the country as its address and the VAT number as a tax ID (kept in metadata when Stripe
 * cannot read it as one), ready for Stripe Tax later. Automatic tax stays off. Returns its id.
 */
export async function upsertCustomer(
	existingId: string | null,
	d: CustomerDetails
): Promise<string> {
	const stripe = requireStripe();
	const params = {
		name: d.name,
		// An empty email would clear the one Stripe has.
		...(d.email ? { email: d.email } : {}),
		address: { country: d.country },
		preferred_locales: [d.locale === 'en' ? 'en' : 'pt'],
		metadata: { vat_number: d.vatNumber ?? '' }
	};
	const customer = existingId
		? await stripe.customers.update(existingId, params)
		: await stripe.customers.create(params);
	const wanted = d.vatNumber ? euVatValue(d.country, d.vatNumber) : null;
	const existing = await stripe.customers.listTaxIds(customer.id, { limit: 10 });
	for (const t of existing.data) {
		if (t.value !== wanted) await stripe.customers.deleteTaxId(customer.id, t.id);
	}
	if (wanted && !existing.data.some((t) => t.value === wanted)) {
		try {
			await stripe.customers.createTaxId(customer.id, { type: 'eu_vat', value: wanted });
		} catch (err) {
			if ((err as { type?: string }).type !== 'StripeInvalidRequestError') throw err;
			// Stripe could not read it as a VAT number; it stays in the metadata.
			logger.warn({ customer: customer.id }, 'stripe: VAT number kept in metadata only');
		}
	}
	return customer.id;
}

/** What a Checkout Session starts; the metadata goes to the subscription too. */
export interface CheckoutRequest {
	/**
	 * The Stripe customer that pays. Without one, Checkout creates it when the subscription
	 * starts, from `customerEmail`, so an attempt that is never paid leaves no customer.
	 */
	customerId?: string;
	customerEmail?: string;
	plan: string;
	interval: 'month' | 'year';
	quantity: number;
	locale: 'en' | 'pt-pt';
	/** Read back when the subscription starts (`stripe-sync.ts`). */
	metadata: Record<string, string>;
	/** Where Checkout's cancel button leads, a path of the app. */
	cancelPath: string;
}

export class StripeNotConfigured extends Error {}

/**
 * Starts a Stripe Checkout Session for a subscription and returns the address of its page.
 * Checkout collects the card and the bank's confirmation; the details the app asked for are
 * on the customer already.
 */
export async function createCheckoutSession(req: CheckoutRequest): Promise<string> {
	const stripe = requireStripe();
	const price = stripePriceData(req.plan, req.interval);
	if (!price) throw new StripeNotConfigured(`No amount or Stripe product for plan ${req.plan}`);
	const origin = ORIGIN.replace(/\/$/, '');
	const session = await stripe.checkout.sessions.create({
		mode: 'subscription',
		...(req.customerId ? { customer: req.customerId } : { customer_email: req.customerEmail }),
		client_reference_id: req.metadata.caderno_account ?? req.metadata.caderno_creator,
		line_items: [{ quantity: req.quantity, price_data: price }],
		// Cards only, whatever the dashboard enables: the retries and the bank's confirmation
		// are built and proved for cards. Wallets that Stripe treats as cards stay.
		allowed_payment_method_types: ['card'],
		metadata: req.metadata,
		subscription_data: { metadata: req.metadata },
		automatic_tax: { enabled: false },
		locale: req.locale === 'en' ? 'en' : 'pt',
		success_url: `${origin}/stripe/checkout?session_id={CHECKOUT_SESSION_ID}`,
		cancel_url: `${origin}${req.cancelPath}`
	});
	if (!session.url) throw new Error('Stripe returned a Checkout Session without a page');
	return session.url;
}

/**
 * The subscription's own invoices (renewals, seat changes) and Stripe's invoice page take
 * cards only too, and a card paid there becomes the subscription's card for the next renewal.
 */
export async function keepToCards(sub: Stripe.Subscription): Promise<void> {
	const settings = sub.payment_settings;
	const cardsOnly =
		settings?.payment_method_types?.length === 1 && settings.payment_method_types[0] === 'card';
	if (cardsOnly && settings?.save_default_payment_method === 'on_subscription') return;
	await requireStripe().subscriptions.update(sub.id, {
		payment_settings: {
			payment_method_types: ['card'],
			save_default_payment_method: 'on_subscription'
		}
	});
}

/** Cancels at the end of the paid period, or takes that back. */
export async function setStripeCancelAtPeriodEnd(id: string, cancel: boolean): Promise<void> {
	await requireStripe().subscriptions.update(id, { cancel_at_period_end: cancel });
}

/**
 * Cancels now, without a refund or a final invoice, and voids an open invoice, so a later
 * retry or a visit to its page cannot charge a plan that ended.
 */
export async function cancelStripeNow(id: string): Promise<void> {
	await cancelSubscriptionNow(requireStripe(), id);
}

/** Whether Stripe has the subscription as cancelled. */
export async function stripeSubscriptionCancelled(id: string): Promise<boolean> {
	return (await requireStripe().subscriptions.retrieve(id)).status === 'canceled';
}

/**
 * A paid team's new number of seats. Stripe prorates the change and invoices it at once:
 * added seats are charged now, removed ones become a credit on the next invoice. A charge that
 * fails or needs the bank's confirmation makes the subscription past due, as a renewal would.
 */
export async function changeStripeSeats(id: string, seats: number): Promise<void> {
	const stripe = requireStripe();
	const sub = await stripe.subscriptions.retrieve(id);
	const item = sub.items.data[0];
	if (!item) throw new Error(`Stripe subscription ${id} has no items`);
	if (item.quantity === seats) return;
	await stripe.subscriptions.update(id, {
		items: [{ id: item.id, quantity: seats }],
		proration_behavior: 'always_invoice'
	});
}

/**
 * From monthly to yearly billing: Stripe charges the year now, less the unused part of the
 * month, and a new yearly period starts. Returns its end.
 */
export async function switchStripeToYear(id: string, plan: string): Promise<Date> {
	const stripe = requireStripe();
	const price = stripePriceData(plan, 'year');
	if (!price) throw new StripeNotConfigured(`No amount or Stripe product for plan ${plan}`);
	const sub = await stripe.subscriptions.retrieve(id);
	const item = sub.items.data[0];
	if (!item) throw new Error(`Stripe subscription ${id} has no items`);
	const updated = await stripe.subscriptions.update(id, {
		items: [{ id: item.id, price_data: price, quantity: item.quantity ?? 1 }],
		// The switch takes back a cancellation, as the row does: the plan runs on into the year.
		cancel_at_period_end: false,
		billing_cycle_anchor: { type: 'now' },
		proration_behavior: 'always_invoice'
	});
	return stripePeriodEnd(updated);
}

/** Stripe's page for the subscription's open invoice, or null when nothing is due. */
export async function openInvoiceUrl(id: string): Promise<string | null> {
	const sub = await requireStripe().subscriptions.retrieve(id, { expand: ['latest_invoice'] });
	const invoice = sub.latest_invoice;
	if (!invoice || typeof invoice === 'string' || invoice.status !== 'open') return null;
	return invoice.hosted_invoice_url ?? null;
}
