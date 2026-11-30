import { beforeEach } from 'vitest';
import { setStripeForTests } from '#lib/server/billing/stripe.ts';

/**
 * Unit tests run with simulated billing, whatever Stripe key the developer's environment holds,
 * so no test talks to Stripe. A test of the Stripe paths sets its own fake client.
 */
beforeEach(() => setStripeForTests(null));
