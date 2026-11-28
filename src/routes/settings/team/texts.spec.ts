import { describe, expect, it } from 'vitest';
import { prorationText } from './texts';

const base = { remainingDays: 12, periodDays: 30 };

describe('the adjustment of a change of seats in words', () => {
	it('says the share of the period without an amount, as the repository has no prices', () => {
		expect(prorationText({ ...base, seatDelta: 3, amount: null }, null)).toBe(
			'The 3 new seats are charged only for the remaining 12 of 30 days of this period.'
		);
		expect(prorationText({ ...base, seatDelta: 1, amount: null }, null)).toBe(
			'The new seat is charged only for the remaining 12 of 30 days of this period.'
		);
		expect(prorationText({ ...base, seatDelta: -2, amount: null }, null)).toBe(
			'The 2 seats you remove are credited for the remaining 12 of 30 days of this period.'
		);
		expect(prorationText({ ...base, seatDelta: 0, amount: null }, null)).toBe(
			'The number of seats stays the same.'
		);
	});

	it('adds the amount when the hosted pricing gives one', () => {
		expect(prorationText({ ...base, seatDelta: 3, amount: 12 }, 'EUR')).toMatch(
			/^The 3 new seats cost €12\.00 now, for the remaining 12 of 30 days/
		);
		expect(prorationText({ ...base, seatDelta: -2, amount: -8 }, 'EUR')).toMatch(
			/give a credit of €8\.00 .*taken off the next renewal\.$/
		);
		// An amount without a currency is not shown.
		expect(prorationText({ ...base, seatDelta: 3, amount: 12 }, null)).not.toContain('12.00');
	});
});
