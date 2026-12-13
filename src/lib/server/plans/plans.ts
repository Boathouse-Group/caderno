import { randomBytes } from 'node:crypto';
import { NO_LIMITS } from '$app/env/private';
import { and, count, countDistinct, eq, isNull, or, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	admin,
	billingProfile,
	connection,
	inviteRedemption,
	note,
	share,
	team,
	teamMember,
	userPlan
} from '#lib/server/db/schema.ts';
import { recordAdminAction } from '#lib/server/admin/log.ts';
import { NoteError, type ErrorText } from '#lib/server/notes/scope.ts';
import { teamState } from '#lib/server/teams/state.ts';
import { plansConfig, type PlanLimits } from './config';

type Q = Pick<typeof db, 'select'>;

export interface EffectivePlan {
	id: string;
	limits: PlanLimits;
	/** The note limit with accepted invitations counted in; null for none. */
	noteLimit: number | null;
	acceptedInvites: number;
	/** The plan comes from a live team the person is in. */
	fromTeam: boolean;
	/** An admin set this plan by hand (and it has not ended). */
	byAdmin: boolean;
	/** When a plan an admin set by hand ends; null for none. */
	endsAt: Date | null;
	/**
	 * No limit applies: the person is an admin, or the configuration removes every limit for
	 * everyone (NO_LIMITS). `limits` then has every limit off.
	 */
	unlimited: 'admin' | 'everyone' | null;
}

let noLimitsOverride: boolean | undefined;

/** "No limits for everyone", from NO_LIMITS: no plan limit applies to anyone. */
export function noLimitsForEveryone(): boolean {
	return noLimitsOverride ?? NO_LIMITS;
}

/** Tests only: replaces NO_LIMITS (undefined: back to the configuration). */
export function setNoLimitsForTests(on: boolean | undefined): void {
	noLimitsOverride = on;
}

/** The limits of a plan with every limit off. */
function withoutLimits(limits: PlanLimits): PlanLimits {
	return {
		...limits,
		notes: null,
		notesMax: null,
		assistants: null,
		historyDays: null,
		sharedFolders: null,
		storageBytes: null,
		warnAtNotes: []
	};
}

/** Whether no limit applies to the person: admins never have any, and NO_LIMITS removes them for everyone. */
async function limitExemption(userId: string, q: Q): Promise<'admin' | 'everyone' | null> {
	if (noLimitsForEveryone()) return 'everyone';
	const [row] = await q
		.select({ id: admin.userId })
		.from(admin)
		.where(eq(admin.userId, userId))
		.limit(1);
	return row ? 'admin' : null;
}

/** Cookie set by an invite link (/convite/<code>) and read at sign-up. */
export const INVITE_COOKIE = 'invite';

/** No plans configured: a self-hosted install, where nothing is limited. */
export function plansEnabled(): boolean {
	return plansConfig() !== null;
}

/**
 * The plan in force for a person, the one place every limit check reads. Null without plans
 * (a self-hosted install, where nothing is limited).
 */
export async function getPlan(
	userId: string,
	q: Q = db,
	now = new Date()
): Promise<EffectivePlan | null> {
	const config = plansConfig();
	if (!config) return null;
	const [row] = await q.select().from(userPlan).where(eq(userPlan.userId, userId));
	// A plan set by hand until a date is over at that date: the default plan again.
	const endsAt = row?.planEndsAt ?? null;
	const ended = endsAt !== null && endsAt <= now;
	let id = row && config.plans[row.plan] && !ended ? row.plan : config.defaultPlan;
	let fromTeam = false;
	// Members of a live team, and the team space itself, have the team's member plan. When the
	// team ends or the person leaves, they are back on their own plan; nothing is deleted.
	if (config.teams && id === config.defaultPlan && (await inLiveTeam(userId, q))) {
		id = config.teams.memberPlan;
		fromTeam = true;
	}
	const unlimited = await limitExemption(userId, q);
	const limits = unlimited ? withoutLimits(config.plans[id]) : config.plans[id];
	const invites = row?.acceptedInvites ?? 0;
	let noteLimit = limits.notes;
	if (noteLimit !== null) {
		noteLimit += invites * limits.notesPerAcceptedInvite;
		if (limits.notesMax !== null) noteLimit = Math.min(noteLimit, limits.notesMax);
	}
	return {
		id,
		limits,
		noteLimit,
		acceptedInvites: invites,
		fromTeam,
		byAdmin: !ended && !fromTeam && (row?.planSetBy ?? null) !== null,
		endsAt: ended ? null : endsAt,
		unlimited
	};
}

/** Whether the person is in a team, or owns a team space, whose trial or plan is running. */
async function inLiveTeam(userId: string, q: Q): Promise<boolean> {
	const [row] = await q
		.select({ status: team.status, trialEndsAt: team.trialEndsAt })
		.from(team)
		.leftJoin(teamMember, and(eq(teamMember.teamId, team.id), eq(teamMember.userId, userId)))
		.where(or(eq(team.ownerUserId, userId), eq(teamMember.userId, userId)))
		.limit(1);
	return row !== undefined && teamState(row) !== 'ended';
}

/** Notes that count: live ones of the owner, starter-vault notes left out. Received shares count for their owner. */
export async function countNotes(ownerId: string, q: Q = db): Promise<number> {
	const [row] = await q
		.select({ n: count() })
		.from(note)
		.where(and(eq(note.ownerId, ownerId), isNull(note.deletedAt), eq(note.isTemplate, false)));
	return row.n;
}

export async function countAssistants(userId: string, q: Q = db): Promise<number> {
	const [row] = await q
		.select({ n: count() })
		.from(connection)
		// Pending ones are authorizations that may never finish: only active ones count.
		.where(and(eq(connection.userId, userId), eq(connection.status, 'active')));
	return row.n;
}

export async function countSharedFolders(ownerId: string, q: Q = db): Promise<number> {
	const [row] = await q
		.select({ n: countDistinct(share.folderId) })
		.from(share)
		.where(eq(share.ownerId, ownerId));
	return row.n;
}

export class LimitError extends NoteError {
	constructor(
		readonly limit: 'notes' | 'assistants' | 'sharedFolders',
		readonly max: number,
		text: ErrorText
	) {
		super('limit', text);
	}
}

/** Refuses a new note when the owner's notebook is full. Reading, editing and export never stop. */
export async function assertCanCreateNote(ownerId: string, q: Q = db): Promise<void> {
	const plan = await getPlan(ownerId, q);
	if (!plan || plan.noteLimit === null) return;
	if ((await countNotes(ownerId, q)) >= plan.noteLimit) {
		throw new LimitError(
			'notes',
			plan.noteLimit,
			() =>
				`This notebook has reached its limit of ${plan.noteLimit} notes. Existing notes can still be read and edited; ask the person to free space or change plan before creating new ones.`
		);
	}
}

/**
 * The storage cap is full. Not a `LimitError`: it is no plan limit, and its value is never
 * shown, in the message or anywhere else.
 */
export class StorageFullError extends NoteError {
	constructor() {
		super(
			'storage_full',
			() =>
				'This notebook has reached the storage limit of the service. Existing notes can still be read, exported and changed in ways that do not make them longer; ask the person to delete notes and remove them from the recycle bin for good before adding more.'
		);
	}
}

/** Whether any plan has a storage cap, so writes skip every query when none has. */
function storageCapConfigured(): boolean {
	const config = plansConfig();
	return (
		config !== null && Object.values(config.plans).some((p) => (p.storageBytes ?? null) !== null)
	);
}

/** Bytes of note text the owner stores: every note, recycle bin and starter-vault notes included. */
export async function storedBytes(ownerId: string, q: Q = db): Promise<number> {
	const [row] = await q
		.select({ n: sql<number>`coalesce(sum(${note.sizeBytes}), 0)`.mapWith(Number) })
		.from(note)
		.where(eq(note.ownerId, ownerId));
	return row.n;
}

/**
 * Refuses a write that adds `added` bytes when it would take the owner above the storage cap.
 * A write that adds nothing always passes; a new note is also refused once the total has
 * reached the cap, even an empty one.
 */
export async function assertCanStore(
	ownerId: string,
	added: number,
	q: Q = db,
	opts: { create?: boolean } = {}
): Promise<void> {
	if ((added <= 0 && !opts.create) || !storageCapConfigured()) return;
	if (!fitsStorage(await storageUse(ownerId, q), added, opts)) throw new StorageFullError();
}

/** The owner's storage cap and the bytes stored, or null when no cap applies. */
export async function storageUse(
	ownerId: string,
	q: Q = db
): Promise<{ cap: number; stored: number } | null> {
	if (!storageCapConfigured()) return null;
	const cap = (await getPlan(ownerId, q))?.limits.storageBytes ?? null;
	if (cap === null) return null;
	return { cap, stored: await storedBytes(ownerId, q) };
}

/** Whether a write that adds `added` bytes fits under the cap, by the rule of `assertCanStore`. */
export function fitsStorage(
	use: { cap: number; stored: number } | null,
	added: number,
	opts: { create?: boolean } = {}
): boolean {
	if (use === null) return true;
	return !(use.stored + added > use.cap || (opts.create && use.stored >= use.cap));
}

/** Counts a note creation the limit refused, for the C4 email. */
export async function recordRefusedCreate(ownerId: string): Promise<void> {
	const config = plansConfig();
	if (!config) return;
	await db
		.insert(userPlan)
		.values({ userId: ownerId, plan: config.defaultPlan, refusedCreates: 1 })
		.onConflictDoUpdate({
			target: userPlan.userId,
			set: { refusedCreates: sql`${userPlan.refusedCreates} + 1` }
		});
}

/** Refuses a new connection or token beyond the plan, counting those it replaces as gone. */
export async function assertCanAddAssistant(userId: string, replacing = 0): Promise<void> {
	const plan = await getPlan(userId);
	const max = plan?.limits.assistants ?? null;
	if (max === null) return;
	if ((await countAssistants(userId)) - replacing >= max) {
		throw new LimitError('assistants', max, () => `The plan allows ${max} connected assistants`);
	}
}

export async function assertCanShareFolder(
	ownerId: string,
	folderId: string,
	q: Q = db
): Promise<void> {
	const plan = await getPlan(ownerId, q);
	const max = plan?.limits.sharedFolders ?? null;
	if (max === null) return;
	const [already] = await q
		.select({ n: count() })
		.from(share)
		.where(and(eq(share.ownerId, ownerId), eq(share.folderId, folderId)));
	if (already.n > 0) return;
	if ((await countSharedFolders(ownerId, q)) >= max) {
		throw new LimitError('sharedFolders', max, () => `The plan allows sharing ${max} folders`);
	}
}

/** The oldest moment version history reaches, or null for all of it. */
export async function historySince(userId: string, q: Q = db): Promise<Date | null> {
	const plan = await getPlan(userId, q);
	const days = plan?.limits.historyDays ?? null;
	return days === null ? null : new Date(Date.now() - days * 24 * 3600 * 1000);
}

/** One factual line for assistants once the owner passes a warning threshold. */
export async function noteUsageLine(ownerId: string): Promise<string | null> {
	const plan = await getPlan(ownerId);
	if (!plan || plan.noteLimit === null) return null;
	const used = await countNotes(ownerId);
	const threshold = [...plan.limits.warnAtNotes].sort((a, b) => b - a).find((t) => used >= t);
	if (threshold === undefined && used < plan.noteLimit) return null;
	return `Notebook usage: ${used} of ${plan.noteLimit} notes.`;
}

export interface Usage {
	plan: EffectivePlan | null;
	notes: number;
	assistants: number;
	sharedFolders: number;
}

export async function usage(userId: string): Promise<Usage> {
	const [plan, notes, assistants, sharedFolders] = await Promise.all([
		getPlan(userId),
		countNotes(userId),
		countAssistants(userId),
		countSharedFolders(userId)
	]);
	return { plan, notes, assistants, sharedFolders };
}

/** Plans a person can choose on the plan page. */
export function checkoutPlans(): string[] {
	const config = plansConfig();
	if (!config) return [];
	return Object.entries(config.plans)
		.filter(([, p]) => p.checkout)
		.map(([id]) => id);
}

export interface Checkout {
	plan: string;
	name: string;
	country: string;
	vatNumber?: string;
}

/** Simulated payment: records the billing details and switches the plan. Nothing is charged. */
export async function simulateCheckout(userId: string, input: Checkout): Promise<void> {
	if (!checkoutPlans().includes(input.plan)) throw new Error(`Plan "${input.plan}" is not on sale`);
	await db.transaction(async (tx) => {
		await saveBillingProfile(tx, userId, input);
		await setPlan(tx, userId, input.plan);
	});
}

/**
 * The person's billing details as the checkout collected them, with their Stripe customer
 * when payments go through Stripe.
 */
export async function saveBillingProfile(
	q: Pick<typeof db, 'insert'>,
	userId: string,
	input: Omit<Checkout, 'plan'> & { stripeCustomerId?: string }
): Promise<void> {
	const customer = input.stripeCustomerId ? { stripeCustomerId: input.stripeCustomerId } : {};
	await q
		.insert(billingProfile)
		.values({
			userId,
			name: input.name,
			country: input.country,
			vatNumber: input.vatNumber,
			...customer
		})
		.onConflictDoUpdate({
			target: billingProfile.userId,
			set: {
				name: input.name,
				country: input.country,
				vatNumber: input.vatNumber ?? null,
				...customer,
				updatedAt: new Date()
			}
		});
}

/**
 * Stripe says the person's subscription started: the billing details and the plan, in the
 * transaction that starts the subscription. A plan set by hand ends here, as at any checkout.
 */
export async function recordPaidCheckout(
	q: Pick<typeof db, 'insert'>,
	userId: string,
	input: Checkout & { stripeCustomerId: string }
): Promise<void> {
	await saveBillingProfile(q, userId, input);
	await setPlan(q, userId, input.plan);
}

/** The person's Stripe customer, created at their first checkout through Stripe. */
export async function stripeCustomerOf(userId: string): Promise<string | null> {
	const [row] = await db
		.select({ id: billingProfile.stripeCustomerId })
		.from(billingProfile)
		.where(eq(billingProfile.userId, userId));
	return row?.id ?? null;
}

/** Back to the default plan. Nothing is deleted: notes beyond the limit stay readable and editable. */
export async function returnToDefaultPlan(userId: string): Promise<void> {
	const config = plansConfig();
	if (!config) return;
	await setPlan(db, userId, config.defaultPlan);
}

/** Puts the person on a plan without a checkout (a paid plan resuming after a pause). */
export async function changePlan(userId: string, plan: string): Promise<void> {
	await setPlan(db, userId, plan);
}

/** Any plan change but an admin's ends a plan set by hand. */
async function setPlan(q: Pick<typeof db, 'insert'>, userId: string, plan: string): Promise<void> {
	await q
		.insert(userPlan)
		.values({ userId, plan })
		.onConflictDoUpdate({
			target: userPlan.userId,
			set: { plan, planEndsAt: null, planSetBy: null, updatedAt: new Date() }
		});
}

/**
 * An admin puts the person on a plan by hand, until `endsAt` (then the default plan) or with
 * no end, with its row in the admin log in the same transaction.
 */
export async function setPlanByAdmin(
	actorId: string,
	userId: string,
	plan: string,
	endsAt: Date | null
): Promise<void> {
	const config = plansConfig();
	if (!config?.plans[plan]) throw new Error(`Plan "${plan}" is not configured`);
	await db.transaction(async (tx) => {
		await tx
			.insert(userPlan)
			.values({ userId, plan, planEndsAt: endsAt, planSetBy: actorId })
			.onConflictDoUpdate({
				target: userPlan.userId,
				set: { plan, planEndsAt: endsAt, planSetBy: actorId, updatedAt: new Date() }
			});
		await recordAdminAction(tx, {
			actorId,
			action: 'plan_changed',
			targetUserId: userId,
			details: { plan, endsAt: endsAt ? endsAt.toISOString() : null }
		});
	});
}

/** The person's invitation code, created on first use. */
export async function inviteCodeFor(userId: string): Promise<string> {
	const [row] = await db.select().from(userPlan).where(eq(userPlan.userId, userId));
	if (row?.inviteCode) return row.inviteCode;
	const code = randomBytes(6).toString('base64url');
	const config = plansConfig();
	await db
		.insert(userPlan)
		.values({ userId, plan: config?.defaultPlan ?? 'self-hosted', inviteCode: code })
		.onConflictDoUpdate({ target: userPlan.userId, set: { inviteCode: code } });
	return code;
}

export async function inviterByCode(code: string): Promise<string | null> {
	const [row] = await db
		.select({ userId: userPlan.userId })
		.from(userPlan)
		.where(eq(userPlan.inviteCode, code));
	return row?.userId ?? null;
}

/**
 * Counts an accepted invitation once per new account: by an invite link, or by a
 * folder shared before the account existed. Returns false when it was already counted.
 */
export async function recordAcceptedInvite(inviterId: string, newUserId: string): Promise<boolean> {
	if (inviterId === newUserId) return false;
	return db.transaction(async (tx) => {
		const inserted = await tx
			.insert(inviteRedemption)
			.values({ inviterId, newUserId })
			.onConflictDoNothing()
			.returning({ id: inviteRedemption.newUserId });
		if (inserted.length === 0) return false;
		const config = plansConfig();
		await tx
			.insert(userPlan)
			.values({ userId: inviterId, plan: config?.defaultPlan ?? 'self-hosted', acceptedInvites: 1 })
			.onConflictDoUpdate({
				target: userPlan.userId,
				set: { acceptedInvites: sql`${userPlan.acceptedInvites} + 1`, updatedAt: new Date() }
			});
		return true;
	});
}
