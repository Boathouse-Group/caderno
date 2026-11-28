import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { PLANS_CONFIG } from '$app/env/private';
import { logger } from '#lib/server/logger.ts';

const limit = z.number().int().min(0).nullable();

const planSchema = z.object({
	/** Live notes the owner may have; null for no limit. */
	notes: limit,
	/** Extra notes for each accepted invitation, up to `notesMax`. */
	notesPerAcceptedInvite: z.number().int().min(0).default(0),
	notesMax: limit.default(null),
	/** Active connections and API tokens. */
	assistants: limit,
	/** How far back version history reaches, in days. */
	historyDays: limit,
	/** Distinct folders the owner shares. */
	sharedFolders: limit,
	/**
	 * Reasonable-use cap on the bytes of note text an account stores (live notes and the
	 * recycle bin). Never shown in the product. Absent or null: off.
	 */
	storageBytes: limit.optional(),
	/** Note counts at which assistants get a one-line warning. */
	warnAtNotes: z.array(z.number().int().min(0)).default([]),
	/** Whether people can move to this plan from the plan page (payments are simulated). */
	checkout: z.boolean().default(false)
});

/** The team plan's free trial: once per account, with its own seats. */
const trialSchema = z.object({
	/** How long the trial lasts, in days. */
	days: z.number().int().min(1),
	/** Seats a team has during its trial. */
	seats: z.number().int().min(1)
});

/** The team plan. Without it no team can be created. */
const teamsSchema = z
	.object({
		/** The plan whose limits members' personal notebooks and the team space have while the team is live. */
		memberPlan: z.string(),
		/** Fewest seats a team may buy. */
		minSeats: z.number().int().min(1).default(1),
		/** Most seats a team may buy; null for no maximum. */
		maxSeats: limit.default(null),
		/** The free trial. Absent: no trial. */
		trial: trialSchema.optional(),
		/**
		 * Whether admins can buy the team plan (payments are simulated): a new paid team, the
		 * purchase after the trial or a lapse, seat changes. Off, no team can be started, not
		 * even a trial.
		 */
		checkout: z.boolean().default(false)
	})
	.refine((t) => t.maxSeats === null || t.minSeats <= t.maxSeats, {
		message: 'minSeats is above maxSeats',
		path: ['minSeats']
	});

const configSchema = z.object({
	defaultPlan: z.string(),
	plans: z.record(z.string(), planSchema),
	teams: teamsSchema.optional()
});

export type PlanLimits = z.infer<typeof planSchema>;
export type PlansConfig = z.infer<typeof configSchema>;
/** A plans file as written, before the defaults are filled in. */
export type PlansConfigInput = z.input<typeof configSchema>;
export type TeamsConfig = z.infer<typeof teamsSchema>;

let override: PlansConfig | null | undefined;
let loaded: PlansConfig | null | undefined;

/** Reads the contents of a plans file; throws on anything the app could not run with. */
export function parsePlansConfig(raw: unknown): PlansConfig {
	const parsed = configSchema.parse(raw);
	if (!parsed.plans[parsed.defaultPlan]) {
		throw new Error(`PLANS_CONFIG: the default plan "${parsed.defaultPlan}" is not defined`);
	}
	if (parsed.teams && !parsed.plans[parsed.teams.memberPlan]) {
		throw new Error(
			`PLANS_CONFIG: the team member plan "${parsed.teams.memberPlan}" is not defined`
		);
	}
	return parsed;
}

function load(): PlansConfig | null {
	if (!PLANS_CONFIG) return null;
	const parsed = parsePlansConfig(JSON.parse(readFileSync(PLANS_CONFIG, 'utf8')));
	logger.info({ plans: Object.keys(parsed.plans) }, 'plans loaded');
	return parsed;
}

/** The hosted service's plans, or null on a self-hosted install (no limits). */
export function plansConfig(): PlansConfig | null {
	if (override !== undefined) return override;
	if (loaded === undefined) loaded = load();
	return loaded;
}

/** Tests only: replaces the plans in use (null: no limits; undefined: back to PLANS_CONFIG). */
export function setPlansConfigForTests(config: PlansConfigInput | null | undefined): void {
	override = config === null || config === undefined ? config : configSchema.parse(config);
}
