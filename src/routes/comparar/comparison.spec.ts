import { isHttpError } from '@sveltejs/kit';
import { afterEach, describe, expect, it } from 'vitest';
import { setPlansConfigForTests } from '#lib/server/plans/config.ts';
import { pricesIn, pricingConfig, setPricingConfigForTests } from '#lib/server/site/pricing.ts';
import { teamSeatAmount } from '#lib/server/teams/teams.ts';
import { load } from './+page.server';

const plans = {
	defaultPlan: 'free',
	plans: {
		free: {
			notes: 10,
			notesPerAcceptedInvite: 2,
			notesMax: 20,
			assistants: 1,
			historyDays: 3,
			sharedFolders: 1
		},
		personal: { notes: null, assistants: null, historyDays: null, sharedFolders: null }
	}
};

const comparison = {
	checkedOn: '2026-02-03',
	products: {
		notion: {
			currency: 'EUR',
			entry: { plan: 'Plan A', month: 1, year: 12 },
			free: { blocks: 1, uploadMb: 1, historyDays: 1 }
		},
		onenote: {
			currency: 'EUR',
			entry: { plan: 'Plan B', month: 1, year: 12 },
			free: { storageGb: 1 }
		},
		obsidian: {
			currency: 'USD',
			entry: { plan: 'Plan C', month: 1, year: 12, addOn: true },
			free: { historyDays: 1 }
		}
	}
};

const priced = { currency: 'EUR', plans: { personal: { month: 2, year: 24 } } };

function run() {
	return load({} as Parameters<typeof load>[0]) as { prices: unknown };
}

afterEach(() => {
	setPlansConfigForTests(undefined);
	setPricingConfigForTests(undefined);
});

describe('the comparison page', () => {
	it('answers 404 on a self-hosted install', () => {
		setPlansConfigForTests(null);
		setPricingConfigForTests(null);
		try {
			run();
			expect.unreachable('the page loaded');
		} catch (thrown) {
			expect(isHttpError(thrown, 404)).toBe(true);
		}
	});

	it('leaves the prices section out without a pricing file or its comparison key', () => {
		setPlansConfigForTests(plans);
		setPricingConfigForTests(null);
		expect(run().prices).toBeNull();
		setPricingConfigForTests(priced);
		expect(run().prices).toBeNull();
	});

	it('shows the prices section with the comparison key and the date it was read', () => {
		setPlansConfigForTests(plans);
		setPricingConfigForTests({ ...priced, comparison });
		expect(run().prices).toMatchObject({
			checkedOn: '2026-02-03',
			app: {
				plan: 'personal',
				free: {
					notes: 10,
					notesPerAcceptedInvite: 2,
					notesMax: 20,
					historyDays: 3,
					assistants: 1
				}
			},
			obsidian: { plan: 'Plan C', addOn: true }
		});
	});

	it('hides only the prices section when the comparison key is malformed', () => {
		setPlansConfigForTests(plans);
		setPricingConfigForTests({
			currency: 'EUR',
			plans: { personal: { month: 2, year: 24 }, team: { month: 3, year: 30 } },
			comparison: { checkedOn: 'yesterday', products: { notion: 1 } }
		});
		expect(run().prices).toBeNull();
		expect(pricingConfig()).not.toBeNull();
		expect(pricesIn(pricingConfig(), 'en')).toMatchObject({ personal: { month: '€2' } });
		expect(teamSeatAmount('month')).toEqual({ amount: 3, currency: 'EUR' });
		expect(teamSeatAmount('year')).toEqual({ amount: 30, currency: 'EUR' });
	});
});
