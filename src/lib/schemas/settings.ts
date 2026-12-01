import { z } from 'zod';

export const folderFlagSchema = z.object({
	folderId: z.uuid(),
	flag: z.enum(['private', 'protected']),
	value: z.boolean()
});

export const noteProtectSchema = z.object({
	value: z.boolean()
});

export const newSkillSchema = z.object({
	// The name is the note's file name: a separator would put the note in a subfolder.
	title: z
		.string()
		.trim()
		.min(1)
		.max(80)
		.refine((title) => !/[/\\]/.test(title)),
	description: z.string().trim().min(1).max(300),
	/** '' for a general skill, else the folder whose rules it holds. */
	folder: z.string().default('')
});

/** A new skill in the skills folder on screen: its name and when to use it. */
export const folderSkillSchema = newSkillSchema.omit({ folder: true });

/** A built-in skill, by name: to edit it as the person's own copy, or to go back to it. */
export const baseSkillSchema = z.object({ name: z.string().trim().min(1).max(64) });

/** The text of a built-in skill as the person edits it, before their copy exists. */
export const baseSkillEditSchema = z.object({ content: z.string().max(1_000_000) });

/** What saving an edited built-in skill answers when no copy is made. */
export type BaseSkillSaveMessage =
	| { kind: 'limit'; max: number }
	| { kind: 'storage_full' }
	| { kind: 'too_large' }
	| { kind: 'busy' }
	| { kind: 'conflict' };

export const versionSchema = z.object({ version: z.coerce.number().int().min(1) });

export const trashItemSchema = z.object({ id: z.uuid() });

export const newShareSchema = z.object({
	folderId: z.uuid(),
	email: z.email().max(254),
	access: z.enum(['read', 'write'])
});

export const shareIdSchema = z.object({ id: z.uuid() });

export const acceptSkillsSchema = z.object({
	id: z.uuid(),
	fingerprint: z.string().regex(/^[0-9a-f]{64}$/)
});

const billingFields = {
	name: z.string().trim().min(2).max(120),
	/** ISO 3166-1 alpha-2. */
	country: z
		.string()
		.trim()
		.toUpperCase()
		.regex(/^[A-Z]{2}$/),
	/** Optional VAT number (NIF in Portugal). */
	vatNumber: z.string().trim().max(20).default('')
};

export const checkoutSchema = z.object({
	plan: z.string().min(1),
	interval: z.enum(['month', 'year']).default('month'),
	...billingFields
});

/** The cancellation page: its one question, and the pause it offers instead. */
export const cancelPlanSchema = z.object({
	reason: z
		.enum(['too_expensive', 'not_using', 'missing_feature', 'other_tool', 'other'])
		.optional()
		.catch(undefined),
	months: z.coerce.number().int().min(1).max(3).default(1)
});

export const teamNameSchema = z.string().trim().min(2).max(60);

export const teamTrialSchema = z.object({ teamName: teamNameSchema });

/**
 * The team plan's simulated checkout: a new team (with its name) or the seats of the current
 * one. The configured range of seats is checked on the server (`seatRange`).
 */
export const teamCheckoutSchema = z.object({
	teamName: z.string().trim().max(60).default(''),
	seats: z.coerce.number().int().min(1).max(10_000),
	interval: z.enum(['month', 'year']).default('month'),
	...billingFields
});

export const teamInviteSchema = z.object({ email: z.email().max(254) });

export const teamInvitationSchema = z.object({ id: z.uuid() });

export const teamMemberSchema = z.object({ userId: z.string().min(1).max(100) });

export const teamRoleSchema = z.object({
	userId: z.string().min(1).max(100),
	role: z.enum(['admin', 'member'])
});

/** The longest name of a passkey. */
export const PASSKEY_NAME_MAX = 60;

/** Control characters and line or paragraph separators, which no name carries. */
export const NAME_CONTROL_CHARACTERS = /[\p{Cc}\p{Zl}\p{Zp}]/u;

/** Whether a passkey name breaks the length or character rule of `passkeyNameSchema`. */
export function passkeyNameRefused(name: string): boolean {
	const trimmed = name.trim();
	return trimmed.length > PASSKEY_NAME_MAX || NAME_CONTROL_CHARACTERS.test(trimmed);
}

/** The name a person gives a passkey, to tell their devices apart. */
export const passkeyNameSchema = z.object({
	name: z
		.string()
		.trim()
		.min(1)
		.max(PASSKEY_NAME_MAX)
		.refine((name) => !NAME_CONTROL_CHARACTERS.test(name))
});

export const passkeyIdSchema = z.object({ id: z.string().min(1).max(200) });

/** Deleting one's own account: the email typed, then `confirmed` from the second question. */
export const ownDeletionSchema = z.object({
	email: z.string().trim().min(1).max(254),
	confirmed: z.literal('yes').optional().catch(undefined)
});
