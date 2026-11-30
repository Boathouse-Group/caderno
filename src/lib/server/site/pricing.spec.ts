import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { logger } from '#lib/server/logger.ts';
import { parsePlansConfig } from '#lib/server/plans/config.ts';
import {
	comparisonPrices,
	formatAmount,
	parseComparison,
	parsePricing,
	periodAmount,
	pricesIn,
	pricingConfig,
	setPricingConfigForTests
} from './pricing';

describe('pricing', () => {
	it('accepts the example file, whose amounts are placeholders', () => {
		const config = parsePricing(
			JSON.parse(
				readFileSync(new URL('../../../../config/pricing.example.json', import.meta.url), 'utf8')
			)
		);
		expect(Object.keys(config.plans)).toEqual(['personal', 'team']);
		for (const price of Object.values(config.plans)) {
			expect([price.month, price.year]).toEqual([0, 0]);
		}
		const comparison = parseComparison(config.comparison);
		expect(comparison?.checkedOn).toBe('2026-01-01');
		expect(Object.keys(comparison!.products)).toEqual([
			'notion',
			'onenote',
			'obsidian',
			'basicmemory'
		]);
		for (const product of Object.values(comparison!.products)) {
			expect([product.entry.month, product.entry.year ?? 0]).toEqual([0, 0]);
			expect(Object.values(product.free).every((value) => value === 0)).toBe(true);
		}
	});

	describe('the comparison key', () => {
		const comparison = {
			checkedOn: '2026-02-03',
			products: {
				notion: {
					currency: 'EUR',
					entry: { plan: 'Plan A', month: 3.5, year: 36 },
					free: { blocks: 1234, uploadMb: 2, historyDays: 1 }
				},
				onenote: {
					currency: 'EUR',
					entry: { plan: 'Plan B', month: 1, year: 10, vatIncluded: true },
					free: { storageGb: 3 }
				},
				obsidian: {
					currency: 'USD',
					entry: { plan: 'Plan C', month: 7, year: 72, addOn: true },
					free: { historyDays: 9 }
				}
			}
		};
		const plans = {
			defaultPlan: 'free',
			plans: {
				free: { notes: 12, assistants: 2, historyDays: 5, sharedFolders: 1 },
				personal: { notes: null, assistants: null, historyDays: null, sharedFolders: null }
			}
		};

		it('is optional, and accepted with every product', () => {
			expect(parseComparison(parsePricing({ currency: 'EUR', plans: {} }).comparison)).toBeNull();
			expect(
				parseComparison(parsePricing({ currency: 'EUR', plans: {}, comparison }).comparison)
			).toEqual(comparison);
		});

		it('refuses a bad date, a missing product, a bad currency or a text amount', () => {
			const withComparison = (change: (copy: typeof comparison) => void) => {
				const copy = structuredClone(comparison);
				change(copy);
				return parseComparison(copy);
			};
			expect(withComparison(() => undefined)).toEqual(comparison);
			expect(withComparison((c) => (c.checkedOn = '3 February'))).toBeNull();
			expect(withComparison((c) => (c.checkedOn = '2026-02-30'))).toBeNull();
			expect(
				withComparison((c) => delete (c.products as Partial<typeof c.products>).onenote)
			).toBeNull();
			expect(withComparison((c) => (c.products.notion.currency = 'euro'))).toBeNull();
			expect(
				withComparison((c) => ((c.products.obsidian.entry as { month: unknown }).month = '6'))
			).toBeNull();
			expect(withComparison((c) => (c.products.notion.free.blocks = -1))).toBeNull();
			expect(withComparison((c) => (c.products.notion.entry.plan = ' '))).toBeNull();
			expect(parseComparison('text')).toBeNull();
		});

		describe('when it is malformed', () => {
			const file = {
				currency: 'EUR',
				plans: { personal: { month: 4, year: 40 }, team: { month: 5, year: 50 } },
				comparison: { checkedOn: 'not a date', products: 'none' }
			};

			it('is logged once with the paths of the issues and no values', () => {
				const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
				try {
					const raw = { checkedOn: 'secret-looking text', products: 'none' };
					expect(parseComparison(raw)).toBeNull();
					expect(parseComparison(raw)).toBeNull();
					expect(error).toHaveBeenCalledTimes(1);
					const [fields] = error.mock.calls[0] as [{ issues: string[] }, string];
					expect(fields).toEqual({ issues: ['checkedOn', 'products'] });
				} finally {
					error.mockRestore();
				}
			});

			it('keeps the file, so the plans keep their prices', () => {
				const pricing = parsePricing(file);
				expect(pricesIn(pricing, 'en')).toMatchObject({ personal: { month: '€4', year: '€40' } });
				expect(periodAmount(pricing, 'team', 'month')).toEqual({ amount: 5, currency: 'EUR' });
				expect(periodAmount(pricing, 'team', 'year')).toEqual({ amount: 50, currency: 'EUR' });
			});

			it('stays in the pricing in use, and only the comparison section is hidden', () => {
				try {
					setPricingConfigForTests(file);
					const pricing = pricingConfig();
					expect(pricing).not.toBeNull();
					expect(periodAmount(pricing, 'team', 'month')).toEqual({ amount: 5, currency: 'EUR' });
					expect(comparisonPrices(pricing, parsePlansConfig(plans), 'en')).toBeNull();
				} finally {
					setPricingConfigForTests(undefined);
				}
			});
		});

		it('formats each product in its own currency, with the app from its plans', () => {
			const pricing = parsePricing({
				currency: 'EUR',
				plans: { personal: { month: 4, year: 40 } },
				comparison
			});
			const shown = comparisonPrices(pricing, parsePlansConfig(plans), 'en');
			expect(shown).toEqual({
				checkedOn: '2026-02-03',
				app: {
					plan: 'personal',
					price: { month: '€4', year: '€40', yearPerMonth: null, vatIncluded: null },
					free: {
						notes: 12,
						notesPerAcceptedInvite: 0,
						notesMax: null,
						historyDays: 5,
						assistants: 2
					}
				},
				notion: {
					plan: 'Plan A',
					price: { month: '€3.50', year: '€36', yearPerMonth: '€3', vatIncluded: null },
					free: { blocks: '1,234', uploadMb: '2', historyDays: 1 }
				},
				onenote: {
					plan: 'Plan B',
					price: { month: '€1', year: '€10', yearPerMonth: null, vatIncluded: true },
					free: { storageGb: '3' }
				},
				obsidian: {
					plan: 'Plan C',
					price: { month: '$7', year: '$72', yearPerMonth: '$6', vatIncluded: null },
					addOn: true,
					free: { historyDays: 9 }
				},
				basicmemory: null
			});
			expect(comparisonPrices(pricing, parsePlansConfig(plans), 'pt-pt')?.notion).toMatchObject({
				price: { month: '3,50 €', yearPerMonth: '3 €' },
				free: { blocks: '1234' }
			});
		});

		describe('Basic Memory', () => {
			const basicmemory = {
				currency: 'USD',
				entry: { plan: 'Plan D', month: 8 },
				free: { trialDays: 4 }
			};
			const withBasicMemory = (entry: unknown) =>
				parsePricing({
					currency: 'EUR',
					plans: { personal: { month: 4, year: 40 } },
					comparison: { ...comparison, products: { ...comparison.products, basicmemory: entry } }
				});

			it('is optional: without it the other products keep their prices', () => {
				const shown = comparisonPrices(
					parsePricing({
						currency: 'EUR',
						plans: { personal: { month: 4, year: 40 } },
						comparison
					}),
					parsePlansConfig(plans),
					'en'
				);
				expect(shown?.basicmemory).toBeNull();
				expect(shown?.notion.price.month).toBe('€3.50');
				expect(shown?.obsidian.price.month).toBe('$7');
			});

			it('shows its monthly price, no yearly one when its page has none, and its trial', () => {
				const shown = comparisonPrices(withBasicMemory(basicmemory), parsePlansConfig(plans), 'en');
				expect(shown?.basicmemory).toEqual({
					plan: 'Plan D',
					price: { month: '$8', year: null, yearPerMonth: null, vatIncluded: null },
					free: { trialDays: 4 }
				});
				const yearly = { ...basicmemory, entry: { ...basicmemory.entry, year: 96 } };
				expect(
					comparisonPrices(withBasicMemory(yearly), parsePlansConfig(plans), 'en')?.basicmemory
						?.price
				).toMatchObject({ year: '$96', yearPerMonth: '$8' });
			});

			it('hides the section like any other product when its entry is malformed', () => {
				const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
				try {
					const broken = { ...basicmemory, free: {} };
					expect(
						comparisonPrices(withBasicMemory(broken), parsePlansConfig(plans), 'en')
					).toBeNull();
				} finally {
					error.mockRestore();
				}
			});
		});

		it('shows nothing without the key, the plans or a price for the compared plan', () => {
			const config = parsePlansConfig(plans);
			const priced = { currency: 'EUR', plans: { personal: { month: 4, year: 40 } } };
			expect(comparisonPrices(parsePricing(priced), config, 'en')).toBeNull();
			expect(comparisonPrices(null, config, 'en')).toBeNull();
			expect(comparisonPrices(parsePricing({ ...priced, comparison }), null, 'en')).toBeNull();
			expect(
				comparisonPrices(parsePricing({ currency: 'EUR', plans: {}, comparison }), config, 'en')
			).toBeNull();
		});
	});

	it('reads the amount of one unit per period for the checkout adjustments, and none without it', () => {
		const config = parsePricing({ currency: 'EUR', plans: { team: { month: 1, year: 10 } } });
		expect(periodAmount(config, 'team', 'month')).toEqual({ amount: 1, currency: 'EUR' });
		expect(periodAmount(config, 'team', 'year')).toEqual({ amount: 10, currency: 'EUR' });
		expect(periodAmount(config, 'personal', 'month')).toBeNull();
		expect(periodAmount(null, 'team', 'month')).toBeNull();
	});

	it('refuses a file without a valid currency or with a text amount', () => {
		expect(() => parsePricing({ currency: 'euro', plans: {} })).toThrow();
		expect(() => parsePricing({ plans: {} })).toThrow();
		expect(() =>
			parsePricing({ currency: 'EUR', plans: { personal: { month: 'X', year: 1 } } })
		).toThrow();
		expect(() =>
			parsePricing({ currency: 'EUR', plans: { personal: { month: -1, year: 1 } } })
		).toThrow();
	});

	it('formats the amounts for the locale, without cents for whole numbers', () => {
		const nbsp = ' ';
		expect(formatAmount(123, 'EUR', 'pt-pt')).toBe(`123${nbsp}€`);
		expect(formatAmount(123, 'EUR', 'en')).toBe('€123');
		expect(formatAmount(12.5, 'EUR', 'en')).toBe('€12.50');
	});

	it('gives each priced plan its amounts and VAT note, and nothing without a file', () => {
		const config = parsePricing({
			currency: 'EUR',
			plans: {
				personal: { month: 3, year: 30, vatIncluded: true },
				team: { month: 2, year: 20 }
			}
		});
		expect(pricesIn(config, 'en')).toEqual({
			personal: { month: '€3', year: '€30', vatIncluded: true },
			team: { month: '€2', year: '€20', vatIncluded: null }
		});
		expect(pricesIn(null, 'en')).toEqual({});
	});
});
