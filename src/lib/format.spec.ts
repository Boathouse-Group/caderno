import { beforeEach, describe, expect, it, vi } from 'vitest';

const locale = vi.hoisted(() => ({ current: 'pt-pt' }));
vi.mock('#lib/paraglide/runtime.js', () => ({ getLocale: () => locale.current }));

import { formatBytes, formatShortDateTime } from './format.ts';

const now = new Date('2026-11-27T12:00:00Z');

describe('formatBytes', () => {
	it('uses the largest unit below 1024, in the reader’s language', () => {
		locale.current = 'en';
		expect(formatBytes(0)).toBe('0 bytes');
		expect(formatBytes(1536)).toBe('1.5 kB');
		expect(formatBytes(7.5 * 1024 * 1024)).toBe('7.5 MB');
		locale.current = 'pt-pt';
		expect(formatBytes(7.5 * 1024 * 1024)).toBe('7,5 MB');
	});
});

describe('formatShortDateTime', () => {
	beforeEach(() => {
		locale.current = 'pt-pt';
	});

	it('shows day, month and time in the current year, in pt-PT', () => {
		expect(formatShortDateTime('2026-11-27T03:18:00Z', { now, timeZone: 'Europe/Lisbon' })).toBe(
			'27/11, 03:18'
		);
		expect(formatShortDateTime('2026-11-05T15:08:00Z', { now, timeZone: 'Europe/Lisbon' })).toBe(
			'05/11, 15:08'
		);
	});

	it('shows day, month and year without the time in another year, in pt-PT', () => {
		expect(formatShortDateTime('2025-11-27T03:18:00Z', { now, timeZone: 'Europe/Lisbon' })).toBe(
			'27/11/2025'
		);
	});

	it('follows the same rules in English', () => {
		locale.current = 'en';
		expect(formatShortDateTime('2026-11-27T15:18:00Z', { now, timeZone: 'Europe/Lisbon' })).toBe(
			'Nov 27, 3:18 PM'
		);
		expect(formatShortDateTime('2025-11-27T15:18:00Z', { now, timeZone: 'Europe/Lisbon' })).toBe(
			'Nov 27, 2025'
		);
	});

	it('reads the year and the time in the given time zone', () => {
		// 23:30 UTC on 31 December 2025 is already 2026 in Tokyo.
		expect(formatShortDateTime('2025-12-31T23:30:00Z', { now, timeZone: 'UTC' })).toBe(
			'31/12/2025'
		);
		expect(formatShortDateTime('2025-12-31T23:30:00Z', { now, timeZone: 'Asia/Tokyo' })).toBe(
			'01/01, 08:30'
		);
		expect(
			formatShortDateTime('2026-11-27T03:18:00Z', { now, timeZone: 'America/Los_Angeles' })
		).toBe('26/11, 19:18');
	});
});
