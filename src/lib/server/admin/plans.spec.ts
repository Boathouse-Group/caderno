import { describe, expect, it } from 'vitest';
import { parsePlansConfig } from '#lib/server/plans/config.ts';
import { pricesIn } from '#lib/server/site/pricing.ts';
import { adminPlans } from './plans';

const PLANS = {
	free: { notes: 10, assistants: 1, historyDays: 7, sharedFolders: 1 },
	personal: { notes: null, assistants: null, historyDays: 90, sharedFolders: null, checkout: true }
};

const prices = pricesIn(
	{
		currency: 'EUR',
		plans: { personal: { month: 4, year: 40 }, team: { month: 6, year: 60 } }
	},
	'en'
);

describe('adminPlans', () => {
	it('lists the limit sets, then Enterprise, and no Team card without `teams`', () => {
		const shown = adminPlans(parsePlansConfig({ defaultPlan: 'free', plans: PLANS }), prices);
		expect(shown.plans.map((p) => p.id)).toEqual(['free', 'personal']);
		expect(shown.plans[0]).toMatchObject({ notes: 10, storageBytes: null, price: null });
		expect(shown.plans[1].price).toEqual({ month: '€4', year: '€40' });
		expect(shown.team).toBeNull();
		expect(shown.enterprise).toBe(true);
	});

	it('shows the team plan from `teams`, with its trial only when the checkout is on', () => {
		const teams = {
			memberPlan: 'personal',
			minSeats: 2,
			maxSeats: 9,
			trial: { days: 5, seats: 3 }
		};
		const on = adminPlans(
			parsePlansConfig({ defaultPlan: 'free', plans: PLANS, teams: { ...teams, checkout: true } }),
			prices
		);
		expect(on.team).toEqual({
			memberPlan: 'personal',
			minSeats: 2,
			maxSeats: 9,
			trial: { days: 5, seats: 3 },
			checkout: true,
			price: { month: '€6', year: '€60' }
		});
		// The Team card adds nothing to the plans an admin can set on an account.
		expect(on.plans.map((p) => p.id)).toEqual(['free', 'personal']);

		const off = adminPlans(parsePlansConfig({ defaultPlan: 'free', plans: PLANS, teams }), {});
		expect(off.team).toMatchObject({ checkout: false, trial: null, maxSeats: 9, price: null });
	});

	it('shows nothing on an install without plans', () => {
		expect(adminPlans(null, prices)).toEqual({ plans: [], team: null, enterprise: false });
	});
});
