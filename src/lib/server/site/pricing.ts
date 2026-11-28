import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { PRICING_CONFIG } from '$app/env/private';
import { logger } from '#lib/server/logger.ts';

const planPriceSchema = z.object({
	/** The amount of one month and of one year. For the team plan, of one seat (one person). */
	month: z.number().nonnegative(),
	year: z.number().nonnegative(),
	/** Whether the amounts include VAT. Unset: the pricing page says nothing about VAT. */
	vatIncluded: z.boolean().optional()
});

/**
 * The hosted service's public prices. Amounts only: the minimum of seats and the length of the
 * team trial are rules in `#lib/teams.ts`, and the plan limits are in PLANS_CONFIG.
 */
const pricingSchema = z.object({
	/** ISO 4217 code, such as "EUR". */
	currency: z
		.string()
		.trim()
		.regex(/^[A-Z]{3}$/),
	/** Per plan id of PLANS_CONFIG; the team plan is `team`. A plan left out shows no price. */
	plans: z.record(z.string(), planPriceSchema)
});

export type PricingConfig = z.infer<typeof pricingSchema>;

/** A plan's prices as the pricing page shows them, formatted for one locale. */
export interface ShownPrice {
	month: string;
	year: string;
	vatIncluded: boolean | null;
}

/** Validates the contents of a pricing file (see config/pricing.example.json). */
export function parsePricing(json: unknown): PricingConfig {
	return pricingSchema.parse(json);
}

/** The amount of one unit of a plan for one billing period, or null when the pricing has none. */
export function periodAmount(
	config: PricingConfig | null,
	plan: string,
	interval: 'month' | 'year'
): { amount: number; currency: string } | null {
	const price = config?.plans[plan];
	return price ? { amount: price[interval], currency: config.currency } : null;
}

/** An amount in the locale's currency format, without cents when it is a whole number. */
export function formatAmount(amount: number, currency: string, locale: string): string {
	const digits = Number.isInteger(amount) ? 0 : 2;
	return new Intl.NumberFormat(locale, {
		style: 'currency',
		currency,
		minimumFractionDigits: digits,
		maximumFractionDigits: digits
	}).format(amount);
}

/** Each priced plan's amounts formatted for one locale. */
export function pricesIn(config: PricingConfig | null, locale: string): Record<string, ShownPrice> {
	if (!config) return {};
	const prices: Record<string, ShownPrice> = {};
	for (const [plan, price] of Object.entries(config.plans)) {
		prices[plan] = {
			month: formatAmount(price.month, config.currency, locale),
			year: formatAmount(price.year, config.currency, locale),
			vatIncluded: price.vatIncluded ?? null
		};
	}
	return prices;
}

let override: PricingConfig | null | undefined;
let loaded: PricingConfig | null | undefined;

/**
 * The public prices of the hosted service, or null when PRICING_CONFIG is unset or invalid.
 * A broken file must not take the pricing page down: it is logged and the page shows no prices.
 */
export function pricingConfig(): PricingConfig | null {
	if (override !== undefined) return override;
	if (loaded !== undefined) return loaded;
	if (!PRICING_CONFIG) return (loaded = null);
	try {
		loaded = parsePricing(JSON.parse(readFileSync(PRICING_CONFIG, 'utf8')));
		logger.info({ plans: Object.keys(loaded.plans) }, 'pricing loaded');
	} catch (err) {
		logger.error({ err }, 'PRICING_CONFIG could not be read; the pricing page shows no prices');
		loaded = null;
	}
	return loaded;
}

/** Tests only: replaces the pricing in use (null: none; undefined: back to PRICING_CONFIG). */
export function setPricingConfigForTests(config: PricingConfig | null | undefined): void {
	override = config === null || config === undefined ? config : parsePricing(config);
}
