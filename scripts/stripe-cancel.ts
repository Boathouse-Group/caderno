/**
 * Cancelling Stripe subscriptions, shared by the app (src/lib/server/billing/stripe.ts) and the
 * operator script (scripts/delete-account.ts), which runs without the app's configuration.
 * Decision 0129.
 */
import Stripe from 'stripe';

/** The API version every request and every webhook event of the app speaks. */
export const STRIPE_API_VERSION = '2026-11-18.endive';

/**
 * A Stripe client for a test-mode key (`sk_test_…` or `rk_test_…`), or an error message: live
 * keys are refused, as at the app's start.
 */
export function testModeStripe(key: string | undefined): Stripe | string {
	const k = key?.trim() ?? '';
	if (!k) return 'STRIPE_SECRET_KEY is not set.';
	if (!/^(sk|rk)_test_[A-Za-z0-9]+$/.test(k)) {
		return 'STRIPE_SECRET_KEY must be a test-mode key; live keys are refused.';
	}
	return new Stripe(k, { apiVersion: STRIPE_API_VERSION, maxNetworkRetries: 2 });
}

/**
 * Cancels now, without a refund or a final invoice, and voids an open invoice, so a later
 * retry or a visit to its page cannot charge a plan that ended.
 */
export async function cancelSubscriptionNow(stripe: Stripe, id: string): Promise<void> {
	const sub = await stripe.subscriptions.retrieve(id);
	if (sub.status !== 'canceled') {
		await stripe.subscriptions.cancel(id, { invoice_now: false, prorate: false });
	}
	const invoiceId =
		typeof sub.latest_invoice === 'string' ? sub.latest_invoice : sub.latest_invoice?.id;
	if (!invoiceId) return;
	const invoice = await stripe.invoices.retrieve(invoiceId);
	if (invoice.status === 'open') await stripe.invoices.voidInvoice(invoiceId);
}

/**
 * After an account was deleted: cancels the Stripe subscriptions that went with it (the
 * deletion plan's `stripeSubscriptions`). Returns the ids it could not cancel, for the owner to
 * cancel in the dashboard; the deletion stands either way.
 */
export async function cancelAfterDeletion(stripe: Stripe, ids: string[]): Promise<string[]> {
	const failed: string[] = [];
	for (const id of ids) {
		try {
			await cancelSubscriptionNow(stripe, id);
		} catch {
			failed.push(id);
		}
	}
	return failed;
}
