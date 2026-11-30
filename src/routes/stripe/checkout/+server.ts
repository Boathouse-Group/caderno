import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { stripeEnabled } from '#lib/server/billing/stripe.ts';
import { completeCheckout } from '#lib/server/billing/stripe-sync.ts';

/**
 * Where Stripe Checkout returns after a payment. The subscription starts here when its
 * webhook has not arrived yet (both paths do the same, once), then the person goes on to the
 * page of what they bought. Anything else lands on the plan page, a session id that Stripe
 * does not know included. A failure here never shows an error to someone who has paid: the page
 * says the plan follows (`payment=pending`), and a payment that was refunded because the plan
 * or the team already had a paid one says so (`payment=refused`).
 */
export const GET: RequestHandler = async ({ url }) => {
	const sessionId = url.searchParams.get('session_id') ?? '';
	if (!stripeEnabled() || !/^cs_test_[A-Za-z0-9]+$/.test(sessionId)) {
		redirect(303, '/settings/plan');
	}
	const { kind, outcome } = await completeCheckout(sessionId);
	const page = kind === 'team' ? '/settings/team' : '/settings/plan';
	redirect(303, outcome === 'done' ? page : `${page}?payment=${outcome}`);
};
