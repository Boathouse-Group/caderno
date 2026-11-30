import { error } from '@sveltejs/kit';
import { getLocale } from '#lib/paraglide/runtime.js';
import { plansConfig } from '#lib/server/plans/config.ts';
import { comparisonPrices, pricingConfig } from '#lib/server/site/pricing.ts';
import type { PageServerLoad } from './$types';

/**
 * The comparison describes the hosted service: a self-hosted install answers 404. The prices
 * section comes from the `comparison` key of PRICING_CONFIG, with the app's own plans and prices,
 * and is left out without it.
 */
export const load: PageServerLoad = () => {
	const plans = plansConfig();
	if (!plans) error(404);
	return { prices: comparisonPrices(pricingConfig(), plans, getLocale()) };
};
