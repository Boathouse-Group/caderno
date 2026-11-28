/**
 * The proportional adjustment of a change of seats on a paid team (decision 0050): the
 * billing period stays, and the seats added or removed count only for the whole days left
 * in it. Shared by the server (the checkout and its audit) and the simulated checkout page.
 */

const DAY_MS = 24 * 3600 * 1000;

export interface SeatChange {
	/** Seats before the change. */
	from: number;
	/** Seats after it. */
	to: number;
	/** When the current paid period began and when it ends. */
	periodStart: Date;
	periodEnd: Date;
	now: Date;
	/** The amount of one seat for the whole period, when the hosted pricing has one. */
	seatAmount?: number | null;
}

export interface Proration {
	/** Seats added (positive) or removed (negative). */
	seatDelta: number;
	/** Whole days left in the period, a started day counted as left. */
	remainingDays: number;
	/** Days in the whole period. */
	periodDays: number;
	/** The amount to pay now (positive) or to credit (negative), or null without a seat amount. */
	amount: number | null;
}

/** Rounds to cents, away from the half cent. */
function cents(value: number): number {
	return (Math.sign(value) * Math.round(Math.abs(value) * 100 + Number.EPSILON)) / 100;
}

export function prorateSeats(change: SeatChange): Proration {
	const periodDays = Math.max(
		1,
		Math.round((change.periodEnd.getTime() - change.periodStart.getTime()) / DAY_MS)
	);
	const left = Math.ceil((change.periodEnd.getTime() - change.now.getTime()) / DAY_MS);
	const remainingDays = Math.min(periodDays, Math.max(0, left));
	const seatDelta = change.to - change.from;
	const amount =
		change.seatAmount === null || change.seatAmount === undefined
			? null
			: cents((seatDelta * change.seatAmount * remainingDays) / periodDays);
	return { seatDelta, remainingDays, periodDays, amount: amount === 0 ? 0 : amount };
}
