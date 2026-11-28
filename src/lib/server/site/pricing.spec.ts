import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatAmount, parsePricing, periodAmount, pricesIn } from './pricing';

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
