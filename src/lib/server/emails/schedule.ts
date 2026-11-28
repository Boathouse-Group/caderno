/**
 * When the weekly summary (flow B) goes: Monday at 08:30 in Lisbon, summer time included.
 * Pure functions on the platform's time-zone data (Intl), so tests and the end-to-end
 * helpers can use them without the app.
 */

export const WEEKLY_ZONE = 'Europe/Lisbon';
const WEEKLY_HOUR = 8;
const WEEKLY_MINUTE = 30;
/** The summary still goes this long after 08:30 (a scheduler that was down); later it waits a week. */
export const WEEKLY_SEND_HOURS = 12;

const DAY_MS = 24 * 3600 * 1000;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const formatter = new Intl.DateTimeFormat('en-US', {
	timeZone: WEEKLY_ZONE,
	weekday: 'short',
	year: 'numeric',
	month: 'numeric',
	day: 'numeric',
	hour: 'numeric',
	minute: 'numeric',
	second: 'numeric',
	hourCycle: 'h23'
});

interface WallClock {
	year: number;
	month: number;
	day: number;
	hour: number;
	minute: number;
	second: number;
	/** 0 for Monday … 6 for Sunday. */
	weekday: number;
}

function wallClock(at: Date): WallClock {
	const parts = Object.fromEntries(formatter.formatToParts(at).map((p) => [p.type, p.value]));
	return {
		year: Number(parts.year),
		month: Number(parts.month),
		day: Number(parts.day),
		hour: Number(parts.hour),
		minute: Number(parts.minute),
		second: Number(parts.second),
		weekday: WEEKDAYS.indexOf(parts.weekday)
	};
}

/** Milliseconds Lisbon is ahead of UTC at `at`. */
function offsetAt(at: Date): number {
	const w = wallClock(at);
	const wall = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
	return wall - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant of a wall-clock time in Lisbon. Daylight saving changes there happen at night, never at 08:30. */
function lisbonInstant(year: number, month: number, day: number, hour: number, minute: number) {
	const wall = Date.UTC(year, month - 1, day, hour, minute);
	const first = wall - offsetAt(new Date(wall));
	return new Date(wall - offsetAt(new Date(first)));
}

export interface WeeklySlot {
	/** Monday 08:30 in Lisbon. The summary covers the seven days before it. */
	at: Date;
	/** The Monday as YYYY-MM-DD, for the email key. */
	monday: string;
}

/** The Monday-08:30 slot of the Lisbon week that contains `at` (it may lie after `at`). */
function slotOfWeek(at: Date): WeeklySlot {
	const w = wallClock(at);
	const monday = new Date(Date.UTC(w.year, w.month - 1, w.day) - w.weekday * DAY_MS);
	const [y, mo, d] = [monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate()];
	return {
		at: lisbonInstant(y, mo, d, WEEKLY_HOUR, WEEKLY_MINUTE),
		monday: monday.toISOString().slice(0, 10)
	};
}

/** The slot to send now, or null outside Monday 08:30 to 20:30 in Lisbon. */
export function currentWeeklySlot(now: Date): WeeklySlot | null {
	const slot = slotOfWeek(now);
	const end = slot.at.getTime() + WEEKLY_SEND_HOURS * 3600 * 1000;
	return now >= slot.at && now.getTime() < end ? slot : null;
}

/** The first slot strictly after `after`. */
export function nextWeeklySlot(after: Date): WeeklySlot {
	const slot = slotOfWeek(after);
	if (slot.at > after) return slot;
	// A few hours past the slot, a week later, is inside the next Lisbon week whatever the clocks did.
	return slotOfWeek(new Date(slot.at.getTime() + 7 * DAY_MS + 4 * 3600 * 1000));
}
