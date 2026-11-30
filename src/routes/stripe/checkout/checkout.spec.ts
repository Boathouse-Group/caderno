import Stripe from 'stripe';
import { isRedirect } from '@sveltejs/kit';
import { afterEach, describe, expect, it } from 'vitest';
import { setStripeForTests } from '#lib/server/billing/stripe.ts';
import { GET } from './+server';

afterEach(() => setStripeForTests(undefined));

async function answer(sessionId: string): Promise<unknown> {
	const url = new URL(`http://localhost/stripe/checkout?session_id=${sessionId}`);
	try {
		await GET({ url } as never);
	} catch (err) {
		return err;
	}
	throw new Error('GET returned without a redirect');
}

describe('the return from Stripe Checkout', () => {
	it('sends a session id that Stripe does not know to the plan page', async () => {
		setStripeForTests({
			checkout: {
				sessions: {
					retrieve: () =>
						Promise.reject(
							new Stripe.errors.StripeInvalidRequestError({
								type: 'invalid_request_error',
								code: 'resource_missing',
								message: 'No such checkout.session'
							})
						)
				}
			}
		} as unknown as Stripe);
		const result = await answer('cs_test_madeUp123');
		expect(isRedirect(result)).toBe(true);
		expect(result).toMatchObject({ status: 303, location: '/settings/plan' });
	});

	it('tells someone who has paid that the plan follows when Stripe fails, and shows no error', async () => {
		setStripeForTests({
			checkout: { sessions: { retrieve: () => Promise.reject(new Error('Stripe is down')) } }
		} as unknown as Stripe);
		const result = await answer('cs_test_abc123');
		expect(isRedirect(result)).toBe(true);
		expect(result).toMatchObject({ status: 303, location: '/settings/plan?payment=pending' });
	});
});
