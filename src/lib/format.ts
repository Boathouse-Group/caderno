import { getLocale } from '#lib/paraglide/runtime.js';

/** A date and time in the reader's language, e.g. "26 Nov 2026, 14:05". */
export function formatDateTime(date: Date | string): string {
	return new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(
		new Date(date)
	);
}

/**
 * A short date for crowded rows: day, month and time in the current year ("27/11, 03:18" in
 * pt-PT, "Nov 27, 3:18 AM" in English), day, month and year without the time in any other
 * ("27/11/2025"). `now` and `timeZone` default to the clock and the zone of the runtime.
 */
export function formatShortDateTime(
	date: Date | string,
	{ now = new Date(), timeZone }: { now?: Date; timeZone?: string } = {}
): string {
	const locale = getLocale();
	const value = new Date(date);
	// Numeric day and month read the same everywhere in pt-PT; in English the month is named,
	// because "11/27" and "27/11" are read differently on either side of the Atlantic.
	const day: Intl.DateTimeFormatOptions = locale.startsWith('pt')
		? { day: '2-digit', month: '2-digit', hour: '2-digit' }
		: { day: 'numeric', month: 'short', hour: 'numeric' };
	const year = (d: Date) =>
		new Intl.DateTimeFormat(locale, { year: 'numeric', timeZone }).format(d);
	if (year(value) !== year(now)) {
		const { day: d, month } = day;
		return new Intl.DateTimeFormat(locale, { day: d, month, year: 'numeric', timeZone }).format(
			value
		);
	}
	return new Intl.DateTimeFormat(locale, { ...day, minute: '2-digit', timeZone }).format(value);
}

/** A date in the reader's language, e.g. "26 November 2026". */
export function formatDate(date: Date | string): string {
	return new Intl.DateTimeFormat(getLocale(), { dateStyle: 'long' }).format(new Date(date));
}

/** A size in bytes in the reader's language, in the largest unit below 1024 ("1.5 MB"). */
export function formatBytes(bytes: number): string {
	const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const;
	let value = bytes;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit++;
	}
	return new Intl.NumberFormat(getLocale(), {
		style: 'unit',
		unit: units[unit],
		unitDisplay: unit === 0 ? 'long' : 'short',
		maximumFractionDigits: unit === 0 ? 0 : 1
	}).format(value);
}

/** An amount of money in the reader's language, e.g. "€12.50" or "12,50 €". */
export function formatMoney(amount: number, currency: string): string {
	return new Intl.NumberFormat(getLocale(), { style: 'currency', currency }).format(amount);
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
	['year', 365 * 24 * 3600],
	['month', 30 * 24 * 3600],
	['week', 7 * 24 * 3600],
	['day', 24 * 3600],
	['hour', 3600],
	['minute', 60]
];

/** How long ago, in the reader's language, e.g. "3 days ago" or "há 3 dias". */
export function formatRelative(date: Date | string, now = Date.now()): string {
	const seconds = Math.round((new Date(date).getTime() - now) / 1000);
	const format = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' });
	for (const [unit, size] of UNITS) {
		if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
	}
	return format.format(0, 'minute');
}
