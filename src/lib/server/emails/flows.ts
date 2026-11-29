import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { EMAIL_FLOWS_CONFIG } from '$app/env/private';

/** Lifecycle emails. Texts live in messages/*.json as `email_<id>_*` (lower case). */
export const EMAIL_IDS = [
	'A1',
	'A2',
	'A3',
	'A4',
	'A5',
	'A6',
	'A7',
	'A8',
	'A9',
	// Flow B: the weekly summary.
	'B1',
	'C1',
	'C2',
	'C3',
	'C4',
	'C5',
	// Flow D: paid plans. D1, D2 renewal notices; D3 to D6 a failed payment (days 0, 3, 7, 14);
	// D7 cancellation; D8, D9 win-back.
	'D1',
	'D2',
	'D3',
	'D4',
	'D5',
	'D6',
	'D7',
	'D8',
	'D9',
	// D10: a pause ends in 7 days.
	'D10',
	// The team plan's billing (decision 0034): the D emails of a paid team, to its admins
	// (D6T, the read-only space, to every member).
	'D1T',
	'D2T',
	'D3T',
	'D4T',
	'D5T',
	'D6T',
	// Decision 0049: 30 days after a team lapsed, a reminder to its admins.
	'D8T',
	'E1',
	'E2',
	'E3',
	'E4',
	// Flow F: the team trial, named by its day. The day-0 invitation is the team invitation email.
	'F0',
	'F1',
	'F3',
	'F7',
	'F14',
	'F23',
	'F28',
	'F30',
	'F37',
	// Flow H: issues written by people. H1 news, H2 releases and security notices.
	'H1',
	'H2',
	// A passkey was added to the account.
	'P1',
	// Decision 0049: a folder shared with the person waits for their answer.
	'S1'
] as const;
export type EmailId = (typeof EMAIL_IDS)[number];

/**
 * Transactional emails always go. Marketing ones need the separate consent. `releases` needs
 * the opt-in to the list of releases and security notices. The last two carry an unsubscribe link.
 */
export type EmailCategory = 'transactional' | 'marketing' | 'releases';

/** The issue lists are opt-in by their nature: their category is not configurable. */
const FIXED_CATEGORIES: EmailId[] = ['H1', 'H2'];

const settingsSchema = z.object({
	categories: z
		.record(z.string(), z.enum(['transactional', 'marketing', 'releases']))
		.refine((c) => !FIXED_CATEGORIES.some((id) => id in c), {
			message: `the category of ${FIXED_CATEGORIES.join(' and ')} cannot be changed`
		})
		.default({}),
	/** Hours for each timed email (see `DEFAULT_DELAYS` for what each one counts from). */
	delaysHours: z.record(z.string(), z.number().min(0)).default({}),
	disabled: z.array(z.string()).default([]),
	/** How often the scheduler looks for timed emails, in seconds. */
	tickSeconds: z.number().int().min(10).default(60)
});

const DEFAULT_CATEGORIES: Record<EmailId, EmailCategory> = {
	// Decision 0022: the first steps (A1 to A4) are service messages, the rest of flow A is marketing.
	A1: 'transactional',
	A2: 'transactional',
	A3: 'transactional',
	A4: 'transactional',
	A5: 'marketing',
	A6: 'marketing',
	A7: 'marketing',
	A8: 'marketing',
	A9: 'marketing',
	B1: 'marketing',
	C1: 'transactional',
	C2: 'transactional',
	C3: 'transactional',
	C4: 'transactional',
	C5: 'transactional',
	// Payments are transactional; win-back is re-activation, which is marketing.
	D1: 'transactional',
	D2: 'transactional',
	D3: 'transactional',
	D4: 'transactional',
	D5: 'transactional',
	D6: 'transactional',
	D7: 'transactional',
	D8: 'marketing',
	D9: 'marketing',
	D10: 'transactional',
	D1T: 'transactional',
	D2T: 'transactional',
	D3T: 'transactional',
	D4T: 'transactional',
	D5T: 'transactional',
	D6T: 'transactional',
	D8T: 'transactional',
	E1: 'marketing',
	E2: 'marketing',
	E3: 'marketing',
	E4: 'transactional',
	// Decision 0033: the start of the trial and the changes to the account's state are
	// service emails; the guides, the contact and the usage summary are marketing.
	F0: 'transactional',
	F1: 'transactional',
	F3: 'marketing',
	F7: 'marketing',
	F14: 'marketing',
	F23: 'transactional',
	F28: 'transactional',
	F30: 'transactional',
	F37: 'transactional',
	H1: 'marketing',
	H2: 'releases',
	P1: 'transactional',
	S1: 'transactional'
};

/**
 * Hours each timed email waits. A2, A3, A7, A8, A9 count from the first sign-in; A4 from the
 * first call; A6 from A5; C4 from C3. D1, D2 are hours before an annual renewal; D3 to D6
 * after a failed payment (D6 also moves the account to the free plan); D8, D9 after a paid
 * plan ended; D10 is hours before a pause ends. The team variants (D1T to D6T) use the
 * delays of D1 to D6; D8T counts from the day a team lapsed. E1 to E3 count from the
 * assistant's last activity. F0 to F14 count from the
 * start of a team trial, F23 and F28 are hours before its end, F30 and F37 hours after it.
 */
const DEFAULT_DELAYS: Partial<Record<EmailId, number>> = {
	A2: 24,
	A3: 72,
	A4: 24,
	A6: 120,
	A7: 240,
	A8: 336,
	A9: 504,
	C4: 168,
	D1: 720,
	D2: 168,
	D3: 0,
	D4: 72,
	D5: 168,
	D6: 336,
	D8: 720,
	D9: 2160,
	D10: 168,
	D8T: 720,
	E1: 336,
	E2: 720,
	E3: 1440,
	F0: 0,
	F1: 24,
	F3: 72,
	F7: 168,
	F14: 336,
	F23: 168,
	F28: 48,
	F30: 0,
	F37: 168
};

/**
 * A timed email of flows D, E and F goes at most this many hours after it is due; later it is
 * skipped, so a scheduler that was down, or a deploy, never sends a burst of stale emails.
 */
export const LATE_HOURS = 48;

export interface FlowSettings {
	category: (id: EmailId) => EmailCategory;
	delayHours: (id: EmailId) => number;
	enabled: (id: EmailId) => boolean;
	tickSeconds: number;
}

let cached: FlowSettings | null = null;

/** Settings from the content of a config file (an empty object: the defaults). Throws on a bad file. */
export function parseFlowSettings(raw: unknown): FlowSettings {
	const file = settingsSchema.parse(raw);
	return {
		category: (id) => file.categories[id] ?? DEFAULT_CATEGORIES[id],
		delayHours: (id) => file.delaysHours[id] ?? DEFAULT_DELAYS[id] ?? 0,
		enabled: (id) => !file.disabled.includes(id),
		tickSeconds: file.tickSeconds
	};
}

/** Flow settings: the defaults above, overridden by the JSON file at EMAIL_FLOWS_CONFIG. */
export function flowSettings(): FlowSettings {
	cached ??= parseFlowSettings(
		EMAIL_FLOWS_CONFIG ? JSON.parse(readFileSync(EMAIL_FLOWS_CONFIG, 'utf8')) : {}
	);
	return cached;
}

/** Tests only: replaces the settings in use with the ones of a config (undefined: back to the file). */
export function setFlowSettingsForTests(raw: unknown): void {
	cached = raw === undefined ? null : parseFlowSettings(raw);
}

export const HOUR_MS = 3600 * 1000;

/** Whether an email due at `due` may go at `now`: not before, and at most `LATE_HOURS` late. */
export function inWindow(now: Date, due: Date, lateHours = LATE_HOURS): boolean {
	return now >= due && now.getTime() < due.getTime() + lateHours * HOUR_MS;
}
