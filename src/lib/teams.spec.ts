import { describe, expect, it } from 'vitest';
import { minimumSeatsMatter, offerNamesTrialAndPurchase, seatsHintShown } from './teams.ts';

describe('the team offer text that names the trial', () => {
	const trial = { days: 14, seats: 3 };

	it('shows where plans exist and a trial is configured', () => {
		expect(offerNamesTrialAndPurchase({ plans: true, trial })).toBe(true);
	});

	it('stays hidden when the checkout is on and no trial is configured', () => {
		// "Start with a free trial or buy the seats" would promise a trial that is not there.
		expect(offerNamesTrialAndPurchase({ plans: true, trial: null })).toBe(false);
	});

	it('stays hidden where there are no plans', () => {
		expect(offerNamesTrialAndPurchase({ plans: false, trial })).toBe(false);
		expect(offerNamesTrialAndPurchase({ plans: false, trial: null })).toBe(false);
	});
});

describe('the minimum of seats', () => {
	it('is worth a line only above one, so "At least 1 seats" never shows', () => {
		expect(minimumSeatsMatter(1)).toBe(false);
		expect(minimumSeatsMatter(2)).toBe(true);
		expect(minimumSeatsMatter(3)).toBe(true);
	});

	it('keeps the seats hint when the range has an upper limit or a minimum above one', () => {
		expect(seatsHintShown({ min: 1, max: null })).toBe(false);
		expect(seatsHintShown({ min: 1, max: 20 })).toBe(true);
		expect(seatsHintShown({ min: 3, max: null })).toBe(true);
		expect(seatsHintShown({ min: 3, max: 20 })).toBe(true);
	});
});
