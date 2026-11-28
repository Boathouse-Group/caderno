import { describe, expect, it } from 'vitest';
import { currentWeeklySlot, nextWeeklySlot } from './schedule';

const at = (iso: string) => new Date(iso);

describe('the weekly summary slot (Monday 08:30 in Lisbon)', () => {
	it('is 08:30 UTC in winter, when Lisbon is on UTC', () => {
		expect(currentWeeklySlot(at('2026-11-30T08:29:59Z'))).toBeNull();
		const slot = currentWeeklySlot(at('2026-11-30T08:30:00Z'));
		expect(slot?.at.toISOString()).toBe('2026-11-30T08:30:00.000Z');
		expect(slot?.monday).toBe('2026-11-30');
	});

	it('is 07:30 UTC in summer, when Lisbon is an hour ahead', () => {
		expect(currentWeeklySlot(at('2026-06-01T07:29:00Z'))).toBeNull();
		expect(currentWeeklySlot(at('2026-06-01T07:30:00Z'))?.at.toISOString()).toBe(
			'2026-06-01T07:30:00.000Z'
		);
		// 08:30 UTC is already 09:30 in Lisbon: still inside the sending window.
		expect(currentWeeklySlot(at('2026-06-01T08:30:00Z'))?.monday).toBe('2026-06-01');
	});

	it('follows the clock change on the Sunday before', () => {
		// Summer time starts on 2026-03-29 and ends on 2026-10-25.
		expect(currentWeeklySlot(at('2026-03-30T07:30:00Z'))?.monday).toBe('2026-03-30');
		expect(currentWeeklySlot(at('2026-03-30T07:29:00Z'))).toBeNull();
		expect(currentWeeklySlot(at('2026-10-26T07:30:00Z'))).toBeNull();
		expect(currentWeeklySlot(at('2026-10-26T08:30:00Z'))?.monday).toBe('2026-10-26');
	});

	it('uses the Lisbon date, not the UTC one, near midnight', () => {
		// Sunday 23:30 UTC in summer is already Monday 00:30 in Lisbon, but before 08:30.
		expect(currentWeeklySlot(at('2026-05-31T23:30:00Z'))).toBeNull();
		expect(nextWeeklySlot(at('2026-05-31T23:30:00Z')).monday).toBe('2026-06-01');
	});

	it('sends until 20:30 on Monday and never on another day', () => {
		expect(currentWeeklySlot(at('2026-11-30T20:29:00Z'))?.monday).toBe('2026-11-30');
		expect(currentWeeklySlot(at('2026-11-30T20:30:00Z'))).toBeNull();
		expect(currentWeeklySlot(at('2026-12-01T08:30:00Z'))).toBeNull();
		expect(currentWeeklySlot(at('2026-11-29T08:30:00Z'))).toBeNull();
	});

	it('finds the next slot, a week on once this week’s has passed', () => {
		expect(nextWeeklySlot(at('2026-11-26T12:00:00Z')).at.toISOString()).toBe(
			'2026-11-30T08:30:00.000Z'
		);
		expect(nextWeeklySlot(at('2026-11-30T08:30:00Z')).at.toISOString()).toBe(
			'2026-12-07T08:30:00.000Z'
		);
		expect(nextWeeklySlot(at('2026-03-23T09:00:00Z')).at.toISOString()).toBe(
			'2026-03-30T07:30:00.000Z'
		);
	});
});
