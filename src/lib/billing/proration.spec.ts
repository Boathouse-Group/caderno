import { describe, expect, it } from 'vitest';
import { prorateSeats } from './proration';

const DAY = 24 * 3600 * 1000;
const start = new Date('2026-11-01T10:00:00Z');
const end = new Date('2026-12-01T10:00:00Z');
const at = (days: number) => new Date(start.getTime() + days * DAY);

describe('a change of seats within the billing period (decision 0050)', () => {
	it('counts the whole days left, a started day as left', () => {
		expect(
			prorateSeats({ from: 5, to: 8, periodStart: start, periodEnd: end, now: at(18) })
		).toEqual({ seatDelta: 3, remainingDays: 12, periodDays: 30, amount: null });
		expect(
			prorateSeats({ from: 5, to: 8, periodStart: start, periodEnd: end, now: at(18.2) })
				.remainingDays
		).toBe(12);
		expect(
			prorateSeats({ from: 5, to: 8, periodStart: start, periodEnd: end, now: start }).remainingDays
		).toBe(30);
	});

	it('gives the amount from a seat amount: a charge for added seats, a credit for removed ones', () => {
		const add = prorateSeats({
			from: 5,
			to: 8,
			periodStart: start,
			periodEnd: end,
			now: at(18),
			seatAmount: 10
		});
		expect(add.amount).toBe(12);
		const remove = prorateSeats({
			from: 8,
			to: 6,
			periodStart: start,
			periodEnd: end,
			now: at(18),
			seatAmount: 10
		});
		expect(remove).toMatchObject({ seatDelta: -2, amount: -8 });
	});

	it('rounds to cents and never gives a negative zero', () => {
		const p = prorateSeats({
			from: 5,
			to: 6,
			periodStart: start,
			periodEnd: end,
			now: at(29),
			seatAmount: 1
		});
		expect(p.amount).toBe(0.03);
		const same = prorateSeats({
			from: 5,
			to: 5,
			periodStart: start,
			periodEnd: end,
			now: at(3),
			seatAmount: 7
		});
		expect(Object.is(same.amount, 0)).toBe(true);
	});

	it('stays within the period at its edges, and works for a yearly period', () => {
		const late = prorateSeats({ from: 5, to: 6, periodStart: start, periodEnd: end, now: at(40) });
		expect(late.remainingDays).toBe(0);
		const yearEnd = new Date('2027-11-01T10:00:00Z');
		const year = prorateSeats({
			from: 5,
			to: 7,
			periodStart: start,
			periodEnd: yearEnd,
			now: at(65),
			seatAmount: 100
		});
		expect(year).toMatchObject({ periodDays: 365, remainingDays: 300 });
		expect(year.amount).toBe(164.38);
	});
});
