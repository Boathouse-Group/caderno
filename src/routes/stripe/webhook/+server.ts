import type Stripe from 'stripe';
import type { RequestHandler } from './$types';
import { STRIPE_WEBHOOK_SECRET } from '$app/env/private';
import { stripeClient } from '#lib/server/billing/stripe.ts';
import { handleStripeEvent } from '#lib/server/billing/stripe-sync.ts';
import { logger } from '#lib/server/logger.ts';

/**
 * Stripe's webhook events (decision 0129). The signature is checked by Stripe's library on
 * the raw body; an event that fails it, or one from live mode, is refused. A failure while
 * handling answers 500, so Stripe sends the event again. Without Stripe the address does
 * not exist.
 */
export const POST: RequestHandler = async ({ request }) => {
	const stripe = stripeClient();
	if (!stripe || !STRIPE_WEBHOOK_SECRET) return new Response('Not Found', { status: 404 });
	const signature = request.headers.get('stripe-signature');
	if (!signature) return new Response('Missing signature', { status: 400 });
	let event: Stripe.Event;
	try {
		event = stripe.webhooks.constructEvent(await request.text(), signature, STRIPE_WEBHOOK_SECRET);
	} catch {
		return new Response('Invalid signature', { status: 400 });
	}
	if (event.livemode) {
		logger.error({ event: event.id }, 'stripe: a live-mode event was refused');
		return new Response('Live mode is not accepted', { status: 400 });
	}
	const result = await handleStripeEvent(event);
	logger.info({ event: event.id, type: event.type, result }, 'stripe webhook');
	return Response.json({ received: true });
};
