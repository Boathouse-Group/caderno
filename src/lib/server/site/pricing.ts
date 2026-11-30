import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { PRICING_CONFIG } from '$app/env/private';
import { logger } from '#lib/server/logger.ts';
import type { PlansConfig } from '#lib/server/plans/config.ts';

const planPriceSchema = z.object({
	/** The amount of one month and of one year. For the team plan, of one seat (one person). */
	month: z.number().nonnegative(),
	year: z.number().nonnegative(),
	/** Whether the amounts include VAT. Unset: the pricing page says nothing about VAT. */
	vatIncluded: z.boolean().optional()
});

/**
 * A plan of the hosted service: its amounts and, with Stripe, the Stripe product its checkout
 * charges for. The amounts go to Stripe inline, so no Stripe price is kept anywhere.
 */
const planEntrySchema = planPriceSchema.extend({
	stripeProduct: z
		.string()
		.regex(/^prod_[A-Za-z0-9]+$/)
		.optional()
});

/** ISO 4217 code, such as "EUR". */
const currencySchema = z
	.string()
	.trim()
	.regex(/^[A-Z]{3}$/);

const count = z.number().int().nonnegative();
const size = z.number().nonnegative();

/**
 * Another product's lowest paid plan for one person, as its own pricing page shows it: the plan's
 * name (a product name, not translated), the amounts of one month and one year when paid that
 * way, and whether the plan is an add-on to a free app.
 */
const comparedEntrySchema = planPriceSchema.extend({
	plan: z.string().trim().min(1),
	addOn: z.boolean().optional()
});

const comparedProduct = <Free extends z.ZodRawShape>(free: Free) =>
	z.object({ currency: currencySchema, entry: comparedEntrySchema, free: z.object(free) });

/**
 * The other products' public prices for the comparison page, in the currency each product's page
 * showed, as read on `checkedOn`. Facts that are not numbers are in the page's messages.
 *
 * Basic Memory is optional, so a pricing file written before it joined the page keeps the other
 * products' prices; its cells then say its prices are not checked. Its page shows monthly prices
 * only, so its yearly amount is optional too.
 */
const comparisonSchema = z.object({
	checkedOn: z.iso.date(),
	products: z.object({
		notion: comparedProduct({ blocks: count, uploadMb: size, historyDays: count }),
		onenote: comparedProduct({ storageGb: size }),
		obsidian: comparedProduct({ historyDays: count }),
		basicmemory: z
			.object({
				currency: currencySchema,
				entry: comparedEntrySchema.extend({ year: z.number().nonnegative().optional() }),
				free: z.object({ trialDays: count })
			})
			.optional()
	})
});

/**
 * The hosted service's public prices. Amounts only: the minimum of seats and the length of the
 * team trial are rules in `#lib/teams.ts`, and the plan limits are in PLANS_CONFIG.
 */
const pricingSchema = z.object({
	currency: currencySchema,
	/** Per plan id of PLANS_CONFIG; the team plan is `team`. A plan left out shows no price. */
	plans: z.record(z.string(), planEntrySchema),
	/**
	 * The comparison page's prices, checked on their own by `parseComparison`: a malformed key
	 * must not take the plans' prices down. Unset: the comparison page shows no prices.
	 */
	comparison: z.unknown().optional()
});

export type PricingConfig = z.infer<typeof pricingSchema>;
export type ComparisonPricing = z.infer<typeof comparisonSchema>;

const parsedComparisons = new WeakMap<object, ComparisonPricing | null>();

/**
 * The `comparison` key of a pricing file, or null when it is unset or invalid. An invalid key is
 * logged once, with the paths of the issues and no values.
 */
export function parseComparison(raw: unknown): ComparisonPricing | null {
	if (raw === undefined) return null;
	const known = typeof raw === 'object' && raw !== null ? parsedComparisons.get(raw) : undefined;
	if (known !== undefined) return known;
	const result = comparisonSchema.safeParse(raw);
	if (!result.success) {
		logger.error(
			{ issues: result.error.issues.map((issue) => issue.path.join('.')) },
			'the comparison key of PRICING_CONFIG is invalid; the comparison page shows no prices'
		);
	}
	const parsed = result.success ? result.data : null;
	if (typeof raw === 'object' && raw !== null) parsedComparisons.set(raw, parsed);
	return parsed;
}
export type ComparedProductId = keyof ComparisonPricing['products'];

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

/** A paid plan's amounts as the comparison page shows them, formatted for one locale. */
export interface ComparedPrice {
	month: string;
	/** Null when the product's page shows no yearly price. */
	year: string | null;
	/** The yearly amount per month, only when it comes to a whole number of cents. */
	yearPerMonth: string | null;
	vatIncluded: boolean | null;
}

/** The app's plan the comparison sets against the other products' lowest paid plans. */
export const COMPARED_PLAN = 'personal';

/** Everything the comparison's prices section shows, formatted for one locale. */
export interface ComparisonPrices {
	checkedOn: string;
	app: {
		plan: string;
		price: ComparedPrice;
		/** The default plan's limits; null is no limit. */
		free: {
			notes: number | null;
			notesPerAcceptedInvite: number;
			notesMax: number | null;
			historyDays: number | null;
			assistants: number | null;
		};
	};
	notion: {
		plan: string;
		price: ComparedPrice;
		free: { blocks: string; uploadMb: string; historyDays: number };
	};
	onenote: { plan: string; price: ComparedPrice; free: { storageGb: string } };
	obsidian: { plan: string; price: ComparedPrice; addOn: boolean; free: { historyDays: number } };
	/** Null when the pricing file has no Basic Memory entry. */
	basicmemory: { plan: string; price: ComparedPrice; free: { trialDays: number } } | null;
}

function comparedPrice(
	price: { month: number; year?: number; vatIncluded?: boolean },
	currency: string,
	locale: string
): ComparedPrice {
	const cents = price.year === undefined ? null : Math.round(price.year * 100);
	return {
		month: formatAmount(price.month, currency, locale),
		year: price.year === undefined ? null : formatAmount(price.year, currency, locale),
		yearPerMonth:
			cents !== null && cents % 12 === 0 ? formatAmount(cents / 1200, currency, locale) : null,
		vatIncluded: price.vatIncluded ?? null
	};
}

/**
 * The comparison's prices section, or null when it is not shown: without a valid `comparison`
 * key, without plans, or without the app's own price for COMPARED_PLAN.
 */
export function comparisonPrices(
	pricing: PricingConfig | null,
	plans: PlansConfig | null,
	locale: string
): ComparisonPrices | null {
	const comparison = parseComparison(pricing?.comparison);
	const own = pricing?.plans[COMPARED_PLAN];
	const free = plans?.plans[plans.defaultPlan];
	if (!comparison || !own || !free) return null;
	const number = new Intl.NumberFormat(locale);
	const { notion, onenote, obsidian, basicmemory } = comparison.products;
	return {
		checkedOn: comparison.checkedOn,
		app: {
			plan: COMPARED_PLAN,
			price: comparedPrice(own, pricing.currency, locale),
			free: {
				notes: free.notes,
				notesPerAcceptedInvite: free.notesPerAcceptedInvite,
				notesMax: free.notesMax,
				historyDays: free.historyDays,
				assistants: free.assistants
			}
		},
		notion: {
			plan: notion.entry.plan,
			price: comparedPrice(notion.entry, notion.currency, locale),
			free: {
				blocks: number.format(notion.free.blocks),
				uploadMb: number.format(notion.free.uploadMb),
				historyDays: notion.free.historyDays
			}
		},
		onenote: {
			plan: onenote.entry.plan,
			price: comparedPrice(onenote.entry, onenote.currency, locale),
			free: { storageGb: number.format(onenote.free.storageGb) }
		},
		obsidian: {
			plan: obsidian.entry.plan,
			price: comparedPrice(obsidian.entry, obsidian.currency, locale),
			addOn: obsidian.entry.addOn ?? false,
			free: { historyDays: obsidian.free.historyDays }
		},
		basicmemory: basicmemory
			? {
					plan: basicmemory.entry.plan,
					price: comparedPrice(basicmemory.entry, basicmemory.currency, locale),
					free: { trialDays: basicmemory.free.trialDays }
				}
			: null
	};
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
