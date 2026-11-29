import { z } from 'zod';
import { signInCodeSchema } from './auth.ts';
import { parseAllowList, validAllowEntry } from './instance.ts';

/** The code from the email that makes the admin's sign-in recent. */
export const recentSignInCodeSchema = signInCodeSchema.pick({ code: true });

const userId = z.string().trim().min(1).max(200);

/** A checkbox posts "on" when ticked and nothing otherwise. */
const checkbox = z
	.literal('on')
	.optional()
	.transform((v) => v === 'on');

export const accountTargetSchema = z.object({ userId });

/** A day as an `<input type="date">` posts it; the plan ends at 00:00 UTC on it. */
const day = z.union([z.literal(''), z.iso.date()]).default('');

export const planChangeSchema = z.object({
	userId,
	plan: z.string().trim().min(1).max(60),
	endsOn: day
});

export const accountDeletionSchema = z.object({ userId, email: z.string().trim().min(1).max(254) });

export const signupsSchema = z.object({
	open: checkbox,
	/** The version of the sign-ups the form loaded; empty when the form did not send one. */
	version: z.string().max(100).default(''),
	allow: z
		.string()
		.max(4000)
		.default('')
		.refine((text) => parseAllowList(text).every(validAllowEntry), 'invalid_entries')
});

export const addAdminSchema = z.object({ email: z.email().max(254) });

export const removeAdminSchema = z.object({ userId });

/** The moment a plan given until `day` ends. */
export function planEnd(day: string): Date | null {
	return day ? new Date(`${day}T00:00:00Z`) : null;
}
