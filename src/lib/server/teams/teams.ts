/**
 * The team plan: a team with admins and members, a team space mounted for every member,
 * invitations by email up to the seats, central administration, the audit log and the
 * trial. Decisions 0026 (product rules) and 0027 (how the space is owned).
 *
 * Admin functions take the admin's own id and act on the team that person belongs to
 * (one team per account), so no request can name another team.
 */
import { randomUUID } from 'node:crypto';
import { TEAM_CREATION } from '$app/env/private';
import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { prorateSeats, type Proration } from '#lib/billing/proration.ts';
import {
	billingProfile,
	folder,
	subscription,
	team,
	teamInvitation,
	teamMember,
	teamTrial,
	user
} from '#lib/server/db/schema.ts';
import {
	getVersion,
	listTrash,
	listVersions,
	parseRestored,
	restoreFromTrash,
	restoreVersion,
	type ShownVersion,
	type VersionSummary
} from '#lib/server/notes/history.ts';
import { normalizeNotePath } from '#lib/server/notes/scope.ts';
import { transactionAt } from '#lib/server/notes/service.ts';
import { inTurn, noteKey } from '#lib/server/notes/turns.ts';
import { teamNameSchema } from '#lib/schemas/settings.ts';
import { isAdmin } from '#lib/server/admin/admins.ts';
import { exportNotebook } from '#lib/server/notes/transfer.ts';
import { plansConfig } from '#lib/server/plans/config.ts';
import { periodAmount, pricingConfig } from '#lib/server/site/pricing.ts';
import {
	addMonths,
	getSubscription,
	graceEnd,
	paymentPageUrl,
	retryPayment,
	simulateFailedPayment,
	startSubscription,
	type BillingInterval,
	type StripeLink
} from '#lib/server/billing/subscription.ts';
import {
	changeStripeSeats,
	createCheckoutSession,
	openInvoiceUrl,
	stripeEnabled,
	upsertCustomer,
	withStripeLock
} from '#lib/server/billing/stripe.ts';
import { fixedMountPath, mountAt } from '#lib/notes/mount-path.ts';
import { logger } from '#lib/server/logger.ts';
import { inOwnerFolders } from '#lib/server/sharing/lock.ts';
import {
	forgetFavouritesIn,
	forgetInConnections,
	freeMountName
} from '#lib/server/sharing/sharing.ts';
import type { TeamRole, TeamState, TeamTrialTerms } from '#lib/teams.ts';
import { listTeamEvents, recordTeamEvent, teamEventsCsv, type TeamEvent } from './audit';
import { closeEndedTrials } from './trial';
import {
	TEAM_OWNER_EMAIL_DOMAIN,
	TEAM_OWNER_ID_PREFIX,
	TEAM_SPACE_FOLDER,
	isTeamOwnerEmail,
	teamState
} from './state';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Q = Tx | typeof db;
export type Team = typeof team.$inferSelect;

export type TeamErrorCode =
	| 'disabled'
	| 'in_team'
	| 'trial_used'
	| 'seats'
	| 'not_found'
	| 'forbidden'
	| 'last_admin'
	| 'exists'
	| 'ended'
	| 'closed'
	| 'invalid'
	| 'self';

export class TeamError extends Error {
	constructor(
		readonly code: TeamErrorCode,
		message: string
	) {
		super(message);
	}
}

/**
 * Teams exist on every self-hosted install (no plans configured) and, on the hosted service,
 * where the configuration defines the team plan.
 */
export function teamsEnabled(): boolean {
	const config = plansConfig();
	return config ? Boolean(config.teams) : true;
}

/** The team plan is configured: teams have a trial, a checkout and seats. Without it they have none of them. */
export function teamPlans(): boolean {
	return Boolean(plansConfig()?.teams);
}

/**
 * The team plan can be bought (`teams.checkout`). Without it no team can be started on the
 * hosted service: neither the purchase nor the trial, whose end would lead nowhere.
 */
export function teamCheckout(): boolean {
	return plansConfig()?.teams?.checkout === true;
}

/**
 * The trial a new team can start (`teams.trial`), or null where there is none: no trial
 * configured, or no checkout to follow it.
 */
export function teamTrialTerms(): TeamTrialTerms | null {
	return (teamCheckout() && plansConfig()?.teams?.trial) || null;
}

/**
 * Whether someone without a team is offered a way to start one: a new team where there are no
 * plans (if the instance lets them, `mayCreateTeam`), and otherwise the purchase and, where
 * configured, the trial, both only with the checkout on.
 */
export function teamOffered(): boolean {
	if (!teamsEnabled()) return false;
	return !teamPlans() || teamCheckout();
}

/**
 * Whether the person may create a team. With plans anyone may (a trial or a checkout follows).
 * Without them the instance decides (`TEAM_CREATION`): its admin by default, everyone, or nobody.
 */
export async function mayCreateTeam(
	userId: string,
	mode: 'admin' | 'everyone' | 'off' = TEAM_CREATION
): Promise<boolean> {
	if (!teamsEnabled()) return false;
	if (teamPlans() || mode === 'everyone') return true;
	return mode === 'admin' && (await isAdmin(userId));
}

/** Seats of a team, or null where there is no limit. */
function seatLimit(t: Team): number | null {
	return teamPlans() ? t.seats : null;
}

/** Seats a team may buy: from the configured minimum to the configured maximum. */
export function seatRange(): { min: number; max: number | null } {
	const teams = plansConfig()?.teams;
	return { min: teams?.minSeats ?? 1, max: teams?.maxSeats ?? null };
}

function assertSeats(seats: number, used = 0): void {
	const { min, max } = seatRange();
	if (!Number.isInteger(seats) || seats < Math.max(min, used) || (max !== null && seats > max)) {
		throw new TeamError('seats', `Choose between ${Math.max(min, used)} and ${max ?? 'any'} seats`);
	}
}

function normalizeEmail(email: string): string {
	return email.trim().toLowerCase();
}

function uniqueViolation(err: unknown): boolean {
	const e = err as { code?: string; cause?: { code?: string } };
	return e?.code === '23505' || e?.cause?.code === '23505';
}

interface Membership {
	t: Team;
	role: TeamRole;
	mountName: string;
	folderPath: string;
}

/**
 * With `lock`, the team row is locked first (every administration action queues on it, so
 * locks are always taken in the same order) and the membership is read afterwards, with
 * its row locked too: a role changed while this call waited is the role it reads.
 *
 * The lock is NO KEY UPDATE. Two of them wait for each other, and the audit row of a note
 * change, which only refers to the team, waits for none.
 */
async function membershipOf(userId: string, q: Q = db, lock = false): Promise<Membership | null> {
	if (lock) {
		const [own] = await q
			.select({ teamId: teamMember.teamId })
			.from(teamMember)
			.where(eq(teamMember.userId, userId));
		if (!own) return null;
		await q.select({ id: team.id }).from(team).where(eq(team.id, own.teamId)).for('no key update');
	}
	const query = q
		.select({ t: team, role: teamMember.role, mountName: teamMember.mountName, path: folder.path })
		.from(teamMember)
		.innerJoin(team, eq(team.id, teamMember.teamId))
		.innerJoin(folder, eq(folder.id, team.folderId))
		.where(eq(teamMember.userId, userId));
	const [row] = lock ? await query.for('no key update', { of: [team, teamMember] }) : await query;
	return row ? { t: row.t, role: row.role, mountName: row.mountName, folderPath: row.path } : null;
}

async function adminOf(adminId: string, q: Q = db, lock = false): Promise<Membership> {
	const m = await membershipOf(adminId, q, lock);
	if (!m || m.role !== 'admin') throw new TeamError('forbidden', 'Only team admins can do this');
	return m;
}

async function seatsUsed(teamId: string, q: Q = db): Promise<number> {
	const [[members], [invites]] = await Promise.all([
		q.select({ n: count() }).from(teamMember).where(eq(teamMember.teamId, teamId)),
		q.select({ n: count() }).from(teamInvitation).where(eq(teamInvitation.teamId, teamId))
	]);
	return members.n + invites.n;
}

async function adminCount(teamId: string, q: Q): Promise<number> {
	const [row] = await q
		.select({ n: count() })
		.from(teamMember)
		.where(and(eq(teamMember.teamId, teamId), eq(teamMember.role, 'admin')));
	return row.n;
}

async function emailOf(userId: string, q: Q = db): Promise<string> {
	const [row] = await q.select({ email: user.email }).from(user).where(eq(user.id, userId));
	return row?.email ?? '';
}

/** Whether the person may still start a team trial (once per account). */
export async function trialAvailable(userId: string): Promise<boolean> {
	const [row] = await db.select().from(teamTrial).where(eq(teamTrial.userId, userId));
	return !row;
}

export interface Billing {
	name: string;
	country: string;
	vatNumber?: string;
	/** Monthly by default. */
	interval?: BillingInterval;
}

/** A paid period that Stripe charged: its subscription, the period's end and the customer. */
export interface StripePaid extends StripeLink {
	customerId: string;
}

/** The plan id written on a paid team's subscription. */
export const TEAM_SUBSCRIPTION_PLAN = 'team';

export type NewTeam =
	| { creatorId: string; name: string; trial: true; selfHosted?: false }
	| {
			creatorId: string;
			name: string;
			trial: false;
			selfHosted?: false;
			seats: number;
			billing: Billing;
			/** Paid through Stripe Checkout; absent, the checkout is simulated. */
			stripe?: StripePaid;
	  }
	/** A team on an install without plans: no trial, checkout or seats. */
	| { creatorId: string; name: string; trial: false; selfHosted: true };

/**
 * Creates a team with its creator as the first admin: a trial (up to the trial seats, once
 * per account) or a paid team after the simulated checkout, where plans are configured, or
 * a plain team where they are not, if the instance lets this person create teams.
 * Nothing is charged.
 */
export async function createTeam(input: NewTeam): Promise<Team> {
	if (!teamsEnabled()) throw new TeamError('disabled', 'Teams are not offered here');
	if (input.selfHosted) {
		if (teamPlans()) throw new TeamError('disabled', 'Teams have a trial or a plan here');
		if (!(await mayCreateTeam(input.creatorId))) {
			throw new TeamError('closed', 'You cannot create a team on this installation');
		}
	} else if (!teamPlans()) {
		throw new TeamError('disabled', 'There is no trial or checkout on this installation');
	} else if (!teamCheckout()) {
		// Without the checkout neither a paid team nor a trial: the trial's end would lead nowhere.
		throw new TeamError('disabled', 'The team plan is not offered here');
	}
	const trial = input.trial ? teamTrialTerms() : null;
	if (input.trial && !trial) throw new TeamError('disabled', 'There is no team trial here');
	const name = input.name.trim();
	if (await membershipOf(input.creatorId)) {
		throw new TeamError('in_team', 'You are already in a team');
	}
	if (input.trial && !(await trialAvailable(input.creatorId))) {
		throw new TeamError('trial_used', 'The team trial was already used by this account');
	}
	if (!input.trial && !input.selfHosted) assertSeats(input.seats);
	const ownerId = `${TEAM_OWNER_ID_PREFIX}${randomUUID()}`;
	const mountName = await freeMountName(input.creatorId, name, name);
	try {
		return await db.transaction(async (tx) => {
			const now = new Date();
			await tx.insert(user).values({
				id: ownerId,
				name,
				email: `${ownerId.replace('_', '-')}@${TEAM_OWNER_EMAIL_DOMAIN}`,
				emailVerified: false
			});
			const [space] = await tx
				.insert(folder)
				.values({ ownerId, path: TEAM_SPACE_FOLDER })
				.returning();
			const [created] = await tx
				.insert(team)
				.values({
					name,
					ownerUserId: ownerId,
					folderId: space.id,
					status: input.trial ? 'trial' : 'active',
					// Without plans the seat count is not used: a team there has no limit.
					seats: input.trial ? (trial?.seats ?? 0) : input.selfHosted ? 0 : input.seats,
					createdBy: input.creatorId,
					trialStartedAt: trial ? now : null,
					trialEndsAt: trial ? new Date(now.getTime() + trial.days * 24 * 3600 * 1000) : null,
					paidAt: input.trial ? null : now
				})
				.returning();
			await tx
				.insert(teamMember)
				.values({ teamId: created.id, userId: input.creatorId, role: 'admin', mountName });
			await recordTeamEvent(
				{ teamId: created.id, kind: 'team_created', actorId: input.creatorId, subject: name },
				tx
			);
			if (input.trial) {
				const claimed = await tx
					.insert(teamTrial)
					.values({ userId: input.creatorId, teamId: created.id })
					.onConflictDoNothing()
					.returning({ id: teamTrial.userId });
				if (claimed.length === 0) {
					throw new TeamError('trial_used', 'The team trial was already used by this account');
				}
				await recordTeamEvent(
					{
						teamId: created.id,
						kind: 'trial_started',
						actorId: input.creatorId,
						details: { endsAt: created.trialEndsAt!.toISOString(), seats: created.seats }
					},
					tx
				);
			} else if (!input.selfHosted) {
				await saveBilling(tx, ownerId, input.billing, input.stripe?.customerId);
				await startSubscription(
					ownerId,
					TEAM_SUBSCRIPTION_PLAN,
					input.billing.interval ?? 'month',
					now,
					tx,
					input.stripe
				);
				await recordTeamEvent(
					{
						teamId: created.id,
						kind: 'checkout',
						actorId: input.creatorId,
						details: { seats: created.seats }
					},
					tx
				);
			}
			return created;
		});
	} catch (err) {
		if (uniqueViolation(err)) throw new TeamError('in_team', 'You are already in a team');
		throw err;
	}
}

/** Billing details of a team live with the account that owns its space, its Stripe customer too. */
async function saveBilling(
	tx: Tx,
	ownerId: string,
	billing: Billing,
	stripeCustomerId?: string
): Promise<void> {
	const customer = stripeCustomerId ? { stripeCustomerId } : {};
	await tx
		.insert(billingProfile)
		.values({
			userId: ownerId,
			name: billing.name,
			country: billing.country,
			vatNumber: billing.vatNumber,
			...customer
		})
		.onConflictDoUpdate({
			target: billingProfile.userId,
			set: {
				name: billing.name,
				country: billing.country,
				vatNumber: billing.vatNumber ?? null,
				...customer,
				updatedAt: new Date()
			}
		});
}

export interface TeamView {
	id: string;
	name: string;
	state: TeamState;
	/** Null where there is no limit (no plans configured). */
	seats: number | null;
	seatsUsed: number;
	trialEndsAt: Date | null;
	/** Why a read-only team is read-only: its trial ended, or its payment failed for 14 days. */
	endedBy: 'trial' | 'payment' | null;
	/** The simulated billing of a paid team, for its admins (null for members and other teams). */
	billing: {
		status: 'active' | 'past_due';
		interval: BillingInterval;
		periodEnd: Date;
		/** When a failed payment turns the space read-only. */
		graceEnd: Date | null;
		/** The failed payment waits for the bank's confirmation on Stripe's page. */
		confirm: boolean;
	} | null;
	role: TeamRole;
	/** The name of the space in this person's notebook, and its path there. */
	mount: string;
	path: string;
}

/** The team the person belongs to, as they see it, or null. */
export async function teamFor(userId: string): Promise<TeamView | null> {
	let m = await membershipOf(userId);
	if (!m) return null;
	if (m.t.status === 'trial' && !m.t.trialEndedAt && teamState(m.t) === 'ended') {
		await closeEndedTrials(new Date(), m.t.id);
		m = (await membershipOf(userId))!;
	}
	const state = teamState(m.t);
	const sub =
		m.role === 'admin' && m.t.status === 'active' && teamPlans()
			? await getSubscription(m.t.ownerUserId)
			: null;
	return {
		id: m.t.id,
		name: m.t.name,
		state,
		seats: seatLimit(m.t),
		seatsUsed: await seatsUsed(m.t.id),
		trialEndsAt: m.t.trialEndsAt,
		endedBy: state !== 'ended' ? null : m.t.status === 'lapsed' ? 'payment' : 'trial',
		billing:
			sub && (sub.status === 'active' || sub.status === 'past_due')
				? {
						status: sub.status,
						interval: sub.interval,
						periodEnd: sub.periodEnd,
						graceEnd: sub.paymentFailedAt ? graceEnd(sub.paymentFailedAt) : null,
						confirm: sub.paymentActionRequired
					}
				: null,
		role: m.role,
		mount: m.mountName,
		path: fixedMountPath(m.mountName)
	};
}

export interface TeamMemberView {
	userId: string;
	/** Null for a member without a name, seen by a member who is not admin. */
	name: string | null;
	/** Only admins see emails. */
	email: string | null;
	role: TeamRole;
	joinedAt: Date;
	connectionsRevokedAt: Date | null;
}

/**
 * Members of the person's team and their roles. Admins also see emails, and the part of the
 * email before the @ for those without a name; members see names only. Nothing of their own notebooks.
 */
export async function listMembers(viewerId: string): Promise<TeamMemberView[]> {
	const m = await membershipOf(viewerId);
	if (!m) return [];
	const rows = await db
		.select({ mm: teamMember, name: user.name, email: user.email })
		.from(teamMember)
		.innerJoin(user, eq(user.id, teamMember.userId))
		.where(eq(teamMember.teamId, m.t.id))
		.orderBy(asc(teamMember.joinedAt));
	const isAdmin = m.role === 'admin';
	return rows.map(({ mm, name, email }) => ({
		userId: mm.userId,
		name: name?.trim() || (isAdmin ? email.split('@')[0] : null),
		email: isAdmin ? email : null,
		role: mm.role,
		joinedAt: mm.joinedAt,
		connectionsRevokedAt: isAdmin ? mm.connectionsRevokedAt : null
	}));
}

export interface InvitationView {
	id: string;
	email: string;
	createdAt: Date;
}

/** Invitations of the admin's team that wait for an answer. */
export async function listTeamInvitations(adminId: string): Promise<InvitationView[]> {
	const m = await adminOf(adminId);
	return db
		.select({
			id: teamInvitation.id,
			email: teamInvitation.email,
			createdAt: teamInvitation.createdAt
		})
		.from(teamInvitation)
		.where(eq(teamInvitation.teamId, m.t.id))
		.orderBy(asc(teamInvitation.createdAt));
}

/**
 * Invites an email to the admin's team. It takes a seat at once, so invitations never
 * exceed the seats. Like a pending share, it waits until someone with that email signs
 * up; then they accept or decline it.
 */
export async function inviteMember(
	adminId: string,
	rawEmail: string
): Promise<{ invitation: InvitationView; teamName: string; hasAccount: boolean }> {
	const email = normalizeEmail(rawEmail);
	if (isTeamOwnerEmail(email)) throw new TeamError('not_found', 'This address cannot be invited');
	try {
		return await db.transaction(async (tx) => {
			const m = await adminOf(adminId, tx, true);
			if (teamState(m.t) === 'ended') {
				throw new TeamError('ended', 'The trial has ended: choose a plan to invite people');
			}
			if (normalizeEmail(await emailOf(adminId, tx)) === email) {
				throw new TeamError('self', 'You are already in this team');
			}
			const [member] = await tx
				.select({ id: teamMember.userId })
				.from(teamMember)
				.innerJoin(user, eq(user.id, teamMember.userId))
				.where(and(eq(teamMember.teamId, m.t.id), sql`lower(${user.email}) = ${email}`));
			if (member) throw new TeamError('exists', 'This person is already in the team');
			const [invited] = await tx
				.select({ id: teamInvitation.id })
				.from(teamInvitation)
				.where(and(eq(teamInvitation.teamId, m.t.id), eq(teamInvitation.email, email)));
			if (invited) throw new TeamError('exists', 'This email was already invited');
			const limit = seatLimit(m.t);
			if (limit !== null && (await seatsUsed(m.t.id, tx)) >= limit) {
				throw new TeamError('seats', `All ${limit} seats are taken`);
			}
			const [row] = await tx
				.insert(teamInvitation)
				.values({ teamId: m.t.id, email, invitedBy: adminId })
				.returning();
			await recordTeamEvent(
				{ teamId: m.t.id, kind: 'invitation_sent', actorId: adminId, subject: email },
				tx
			);
			const [account] = await tx
				.select({ id: user.id })
				.from(user)
				.where(sql`lower(${user.email}) = ${email}`);
			return {
				invitation: { id: row.id, email: row.email, createdAt: row.createdAt },
				teamName: m.t.name,
				hasAccount: Boolean(account)
			};
		});
	} catch (err) {
		if (uniqueViolation(err)) throw new TeamError('exists', 'This email was already invited');
		throw err;
	}
}

export async function cancelInvitation(adminId: string, invitationId: string): Promise<void> {
	await db.transaction(async (tx) => {
		const m = await adminOf(adminId, tx, true);
		const rows = await tx
			.delete(teamInvitation)
			.where(and(eq(teamInvitation.id, invitationId), eq(teamInvitation.teamId, m.t.id)))
			.returning({ email: teamInvitation.email });
		if (rows.length === 0) throw new TeamError('not_found', 'Unknown invitation');
		await recordTeamEvent(
			{ teamId: m.t.id, kind: 'invitation_cancelled', actorId: adminId, subject: rows[0].email },
			tx
		);
	});
}

export interface ReceivedInvitation {
	id: string;
	teamName: string;
	invitedBy: string | null;
	createdAt: Date;
	ended: boolean;
}

/** Invitations sent to the person's email. */
export async function invitationsFor(userId: string): Promise<ReceivedInvitation[]> {
	const email = normalizeEmail(await emailOf(userId));
	if (!email) return [];
	const inviter = db
		.select({ id: user.id, name: user.name, email: user.email })
		.from(user)
		.as('inviter');
	const rows = await db
		.select({
			id: teamInvitation.id,
			t: team,
			inviterName: inviter.name,
			inviterEmail: inviter.email,
			createdAt: teamInvitation.createdAt
		})
		.from(teamInvitation)
		.innerJoin(team, eq(team.id, teamInvitation.teamId))
		.leftJoin(inviter, eq(inviter.id, teamInvitation.invitedBy))
		.where(eq(teamInvitation.email, email))
		.orderBy(asc(teamInvitation.createdAt));
	return rows.map((r) => ({
		id: r.id,
		teamName: r.t.name,
		invitedBy: r.inviterName?.trim() || r.inviterEmail?.split('@')[0] || null,
		createdAt: r.createdAt,
		ended: teamState(r.t) === 'ended'
	}));
}

async function invitationForUser(tx: Tx, userId: string, invitationId: string) {
	const email = normalizeEmail(await emailOf(userId, tx));
	const [inv] = await tx
		.select()
		.from(teamInvitation)
		.where(and(eq(teamInvitation.id, invitationId), eq(teamInvitation.email, email)));
	if (!inv) throw new TeamError('not_found', 'Unknown invitation');
	return inv;
}

/** Joins the team: its space appears as a mount, and the member plan applies while it is live. */
export async function acceptInvitation(userId: string, invitationId: string): Promise<void> {
	const mountName = await (async () => {
		const [row] = await db
			.select({ name: team.name })
			.from(teamInvitation)
			.innerJoin(team, eq(team.id, teamInvitation.teamId))
			.where(eq(teamInvitation.id, invitationId));
		return row ? freeMountName(userId, row.name, row.name) : '';
	})();
	try {
		await db.transaction(async (tx) => {
			const inv = await invitationForUser(tx, userId, invitationId);
			const [t] = await tx.select().from(team).where(eq(team.id, inv.teamId)).for('no key update');
			if (teamState(t) === 'ended') {
				throw new TeamError('ended', 'The trial of this team has ended');
			}
			if (await membershipOf(userId, tx)) {
				throw new TeamError('in_team', 'You are already in a team');
			}
			const [members] = await tx
				.select({ n: count() })
				.from(teamMember)
				.where(eq(teamMember.teamId, t.id));
			const limit = seatLimit(t);
			if (limit !== null && members.n >= limit) {
				throw new TeamError('seats', 'The team has no free seat');
			}
			await tx.insert(teamMember).values({ teamId: t.id, userId, role: 'member', mountName });
			await tx.delete(teamInvitation).where(eq(teamInvitation.id, inv.id));
			await recordTeamEvent(
				{ teamId: t.id, kind: 'invitation_accepted', actorId: userId, subject: inv.email },
				tx
			);
		});
	} catch (err) {
		if (uniqueViolation(err)) throw new TeamError('in_team', 'You are already in a team');
		throw err;
	}
}

export async function declineInvitation(userId: string, invitationId: string): Promise<void> {
	await db.transaction(async (tx) => {
		const inv = await invitationForUser(tx, userId, invitationId);
		await tx.delete(teamInvitation).where(eq(teamInvitation.id, inv.id));
		await recordTeamEvent(
			{ teamId: inv.teamId, kind: 'invitation_declined', actorId: userId, subject: inv.email },
			tx
		);
	});
}

async function memberOfTeam(tx: Tx, teamId: string, userId: string) {
	const [row] = await tx
		.select({ role: teamMember.role, email: user.email })
		.from(teamMember)
		.innerJoin(user, eq(user.id, teamMember.userId))
		.where(and(eq(teamMember.teamId, teamId), eq(teamMember.userId, userId)));
	if (!row) throw new TeamError('not_found', 'This person is not in the team');
	return row;
}

/**
 * Takes a person out of the team. Their notes in the team space stay: they belong to the
 * team. The space leaves their notebook and their connections.
 */
export async function removeMember(adminId: string, memberId: string): Promise<void> {
	if (adminId === memberId) throw new TeamError('self', 'Use "leave the team" instead');
	const m = await db.transaction(async (tx) => {
		const admin = await adminOf(adminId, tx, true);
		const target = await memberOfTeam(tx, admin.t.id, memberId);
		if (target.role === 'admin' && (await adminCount(admin.t.id, tx)) <= 1) {
			throw new TeamError('last_admin', 'A team always keeps one admin');
		}
		await tx
			.delete(teamMember)
			.where(and(eq(teamMember.teamId, admin.t.id), eq(teamMember.userId, memberId)));
		await recordTeamEvent(
			{ teamId: admin.t.id, kind: 'member_removed', actorId: adminId, subject: target.email },
			tx
		);
		return admin;
	});
	await forgetInConnections(m.t.folderId, memberId);
	await forgetFavouritesIn(m.t.folderId, memberId);
}

/** The person leaves their team. The last admin cannot: a team never loses its last admin. */
export async function leaveTeam(userId: string): Promise<void> {
	const m = await db.transaction(async (tx) => {
		const own = await membershipOf(userId, tx, true);
		if (!own) throw new TeamError('not_found', 'You are not in a team');
		if (own.role === 'admin' && (await adminCount(own.t.id, tx)) <= 1) {
			throw new TeamError('last_admin', 'Make someone else admin before leaving');
		}
		await tx
			.delete(teamMember)
			.where(and(eq(teamMember.teamId, own.t.id), eq(teamMember.userId, userId)));
		await recordTeamEvent(
			{
				teamId: own.t.id,
				kind: 'member_left',
				actorId: userId,
				subject: await emailOf(userId, tx)
			},
			tx
		);
		return own;
	});
	await forgetInConnections(m.t.folderId, userId);
	await forgetFavouritesIn(m.t.folderId, userId);
}

/** Promotes a member to admin or makes an admin a member again. One admin always stays. */
export async function setRole(adminId: string, memberId: string, role: TeamRole): Promise<void> {
	await db.transaction(async (tx) => {
		const admin = await adminOf(adminId, tx, true);
		const target = await memberOfTeam(tx, admin.t.id, memberId);
		if (target.role === role) return;
		if (role === 'member' && (await adminCount(admin.t.id, tx)) <= 1) {
			throw new TeamError('last_admin', 'A team always keeps one admin');
		}
		await tx
			.update(teamMember)
			.set({ role })
			.where(and(eq(teamMember.teamId, admin.t.id), eq(teamMember.userId, memberId)));
		await recordTeamEvent(
			{
				teamId: admin.t.id,
				kind: 'role_changed',
				actorId: adminId,
				subject: target.email,
				details: { role }
			},
			tx
		);
	});
}

/**
 * Renames the team. Its mount takes the new name for every member, with the usual suffix
 * where a member already has a mount of that name. Notes keep their paths in the space, so
 * links between them are unaffected.
 */
export async function renameTeam(adminId: string, rawName: string): Promise<void> {
	const parsed = teamNameSchema.safeParse(rawName);
	if (!parsed.success) throw new TeamError('invalid', 'Use between 2 and 60 characters');
	const name = parsed.data;
	await db.transaction(async (tx) => {
		const m = await adminOf(adminId, tx, true);
		if (name === m.t.name) return;
		const members = await tx
			.select({ userId: teamMember.userId })
			.from(teamMember)
			.where(eq(teamMember.teamId, m.t.id));
		for (const { userId } of members) {
			const mountName = await freeMountName(userId, name, name, m.t.id, undefined, tx);
			await tx
				.update(teamMember)
				.set({ mountName })
				.where(and(eq(teamMember.teamId, m.t.id), eq(teamMember.userId, userId)));
		}
		await tx.update(team).set({ name, updatedAt: new Date() }).where(eq(team.id, m.t.id));
		await tx.update(user).set({ name }).where(eq(user.id, m.t.ownerUserId));
		await recordTeamEvent(
			{
				teamId: m.t.id,
				kind: 'team_renamed',
				actorId: adminId,
				subject: name,
				details: { from: m.t.name }
			},
			tx
		);
	});
}

/**
 * "Revoke all connections" of a person: every connection and API token they have now
 * loses the team space. Their own notebook stays reachable through them (decision 0026).
 */
export async function revokeMemberConnections(adminId: string, memberId: string): Promise<void> {
	const m = await db.transaction(async (tx) => {
		const admin = await adminOf(adminId, tx, true);
		const target = await memberOfTeam(tx, admin.t.id, memberId);
		await tx
			.update(teamMember)
			// The database clock, like `connection.createdAt` that it is compared with.
			.set({ connectionsRevokedAt: sql`clock_timestamp()` })
			.where(and(eq(teamMember.teamId, admin.t.id), eq(teamMember.userId, memberId)));
		await recordTeamEvent(
			{
				teamId: admin.t.id,
				kind: 'connections_revoked',
				actorId: adminId,
				subject: target.email
			},
			tx
		);
		return admin;
	});
	await forgetInConnections(m.t.folderId, memberId);
}

/** The paid period a seat change of this team keeps, or null when a checkout starts a new one. */
export async function seatChangePeriod(
	t: Pick<Team, 'status' | 'ownerUserId'>,
	q: Q = db
): Promise<{
	start: Date;
	end: Date;
	interval: BillingInterval;
	/** The Stripe subscription that runs the period, or null for simulated billing. */
	stripeSubscriptionId: string | null;
} | null> {
	if (t.status !== 'active') return null;
	const [sub] = await q.select().from(subscription).where(eq(subscription.userId, t.ownerUserId));
	if (!sub || sub.status !== 'active' || sub.plan !== TEAM_SUBSCRIPTION_PLAN) return null;
	return {
		start: addMonths(sub.periodEnd, sub.interval === 'year' ? -12 : -1),
		end: sub.periodEnd,
		interval: sub.interval,
		stripeSubscriptionId: sub.stripeSubscriptionId
	};
}

/** The amount of one team seat for a whole period, from the hosted pricing when it has one. */
export function teamSeatAmount(
	interval: BillingInterval
): { amount: number; currency: string } | null {
	return periodAmount(pricingConfig(), TEAM_SUBSCRIPTION_PLAN, interval);
}

/**
 * Simulated checkout of the team plan: ends the trial (or a trial that ended) with a paid
 * team, or brings back a team that lapsed after a failed payment; like the personal checkout
 * it "charges" at once and starts a new paid period. A change of seats of a paid team whose
 * payment is up to date keeps the current period and its billing (decision 0050): the seats
 * added or removed count for the days left, and the adjustment is returned and audited.
 */
export async function checkoutTeam(
	adminId: string,
	input: { seats: number; billing: Billing },
	now = new Date()
): Promise<{ proration: Proration | null }> {
	if (!teamCheckout()) throw new TeamError('disabled', 'There is no checkout on this installation');
	const stripeId = (await seatChangePeriod((await adminOf(adminId)).t))?.stripeSubscriptionId;
	if (!stripeId) return db.transaction((tx) => applyCheckout(tx, adminId, input, now));
	// The seats change in Stripe under the lock of its subscription, outside any database
	// transaction: Stripe takes its time, and a transaction would hold the team's row meanwhile.
	return withStripeLock(stripeId, async () => {
		const before = await db.transaction(async (tx) => {
			const m = await adminOf(adminId, tx, true);
			assertSeats(input.seats, await seatsUsed(m.t.id, tx));
			const period = await seatChangePeriod(m.t, tx);
			if (period?.stripeSubscriptionId !== stripeId) {
				throw new TeamError('disabled', 'The subscription of the team changed');
			}
			return m.t.seats;
		});
		// Stripe first: a refused change leaves the seats as they were.
		await changeStripeSeats(stripeId, input.seats);
		try {
			return await db.transaction((tx) => applyCheckout(tx, adminId, input, now));
		} catch (err) {
			// The seats no longer fit (people joined meanwhile), or the write failed: Stripe goes back.
			try {
				await changeStripeSeats(stripeId, before);
			} catch (undo) {
				logger.error(
					{ err: undo, stripeSubscriptionId: stripeId, seats: before },
					'stripe: the seats could not be put back; set them in the dashboard'
				);
			}
			throw err;
		}
	});
}

/** The database side of `checkoutTeam`: the seats, the billing details and the audit entry. */
async function applyCheckout(
	tx: Tx,
	adminId: string,
	input: { seats: number; billing: Billing },
	now: Date
): Promise<{ proration: Proration | null }> {
	const m = await adminOf(adminId, tx, true);
	assertSeats(input.seats, await seatsUsed(m.t.id, tx));
	const period = await seatChangePeriod(m.t, tx);
	// With Stripe a new paid period starts only through Checkout (`stripeTeamCheckout`).
	if (!period && stripeEnabled()) {
		throw new TeamError('disabled', 'A new paid period goes through Stripe Checkout');
	}
	await tx
		.update(team)
		.set({ status: 'active', seats: input.seats, paidAt: m.t.paidAt ?? now, updatedAt: now })
		.where(eq(team.id, m.t.id));
	await saveBilling(tx, m.t.ownerUserId, input.billing);
	let proration: Proration | null = null;
	if (period) {
		proration = prorateSeats({
			from: m.t.seats,
			to: input.seats,
			periodStart: period.start,
			periodEnd: period.end,
			now,
			seatAmount: teamSeatAmount(period.interval)?.amount ?? null
		});
	} else {
		await startSubscription(
			m.t.ownerUserId,
			TEAM_SUBSCRIPTION_PLAN,
			input.billing.interval ?? 'month',
			now,
			tx
		);
	}
	await recordTeamEvent(
		{
			teamId: m.t.id,
			kind: 'checkout',
			actorId: adminId,
			details: {
				seats: input.seats,
				previousSeats: m.t.seats,
				from: teamState(m.t, now),
				...(proration
					? {
							remainingDays: proration.remainingDays,
							periodDays: proration.periodDays,
							amount: proration.amount
						}
					: {})
			}
		},
		tx
	);
	return { proration };
}

/** Who pays at a team checkout through Stripe, and in which language Checkout speaks. */
export interface TeamPayer {
	id: string;
	email: string;
	locale: 'en' | 'pt-pt';
}

/**
 * The team checkout with Stripe (decision 0129). A new team, the purchase after a trial or a
 * lapse, and a team without a running subscription go to Stripe Checkout: the result is the
 * address of its page, and the team becomes paid when Stripe says the subscription started.
 * A paid team whose payment is up to date changes its seats at once, and Stripe prorates
 * them. A team whose payment failed goes to Stripe's page for the open invoice instead.
 */
export async function stripeTeamCheckout(
	payer: TeamPayer,
	input: { teamName?: string; seats: number; billing: Billing },
	now = new Date()
): Promise<{ url: string } | { proration: Proration | null }> {
	if (!teamPlans() || !teamCheckout()) {
		throw new TeamError('disabled', 'There is no checkout on this installation');
	}
	const interval = input.billing.interval ?? 'month';
	const customer = {
		name: input.billing.name,
		email: payer.email,
		country: input.billing.country,
		vatNumber: input.billing.vatNumber,
		locale: payer.locale
	};
	const m = await membershipOf(payer.id);
	if (!m) {
		const name = teamNameSchema.safeParse(input.teamName ?? '');
		if (!name.success) throw new TeamError('invalid', 'The team name is not valid');
		assertSeats(input.seats);
		// No customer yet: Checkout creates it when the subscription starts, and the sync puts the
		// details below on it, so a checkout that is never paid leaves nothing in Stripe.
		const url = await createCheckoutSession({
			customerEmail: payer.email,
			plan: TEAM_SUBSCRIPTION_PLAN,
			interval,
			quantity: input.seats,
			locale: payer.locale,
			metadata: {
				caderno_kind: 'team_new',
				caderno_creator: payer.id,
				caderno_team_name: name.data,
				caderno_billing_name: input.billing.name,
				caderno_billing_country: input.billing.country,
				...(input.billing.vatNumber ? { caderno_billing_vat: input.billing.vatNumber } : {}),
				caderno_locale: payer.locale
			},
			cancelPath: '/settings/plan?team'
		});
		return { url };
	}
	if (m.role !== 'admin') throw new TeamError('forbidden', 'Only team admins can do this');
	const sub = await getSubscription(m.t.ownerUserId);
	const [profile] = await db
		.select({ customerId: billingProfile.stripeCustomerId })
		.from(billingProfile)
		.where(eq(billingProfile.userId, m.t.ownerUserId));
	if (sub?.stripeSubscriptionId && sub.status !== 'ended') {
		if (sub.status === 'past_due') {
			const url = (await openInvoiceUrl(sub.stripeSubscriptionId)) ?? sub.paymentUrl;
			if (url) return { url };
		}
		if (profile?.customerId) await upsertCustomer(profile.customerId, customer);
		return checkoutTeam(payer.id, { seats: input.seats, billing: input.billing }, now);
	}
	assertSeats(input.seats, await seatsUsed(m.t.id));
	const customerId = await upsertCustomer(profile?.customerId ?? null, customer);
	await db.transaction((tx) => saveBilling(tx, m.t.ownerUserId, input.billing, customerId));
	const url = await createCheckoutSession({
		customerId,
		plan: TEAM_SUBSCRIPTION_PLAN,
		interval,
		quantity: input.seats,
		locale: payer.locale,
		metadata: {
			caderno_kind: 'team',
			caderno_account: m.t.ownerUserId,
			caderno_team: m.t.id,
			caderno_actor: payer.id
		},
		cancelPath: '/settings/team'
	});
	return { url };
}

/**
 * Stripe says a team's subscription started (the purchase after a trial or a lapse, or a team
 * without a running subscription): the team is paid with the seats bought, its space writable
 * again, and the period is Stripe's. The checkout goes in the audit log.
 */
export async function activatePaidTeam(
	input: {
		teamId: string;
		actorId: string | null;
		seats: number;
		billing: Billing;
		stripe: StripePaid;
	},
	now = new Date()
): Promise<void> {
	await db.transaction(async (tx) => {
		const [t] = await tx.select().from(team).where(eq(team.id, input.teamId)).for('no key update');
		if (!t) throw new TeamError('not_found', 'The team no longer exists');
		// People may have joined or been invited while Checkout was open: the seats bought must
		// still cover them, or the payment is refused and refunded.
		const used = await seatsUsed(t.id, tx);
		if (used > input.seats) {
			logger.warn(
				{ team: t.id, seatsUsed: used, seatsBought: input.seats },
				'teams: a paid checkout buys fewer seats than the team now uses'
			);
			throw new TeamError('seats', 'The team now uses more seats than the checkout bought');
		}
		const [actor] = input.actorId
			? await tx.select({ id: user.id }).from(user).where(eq(user.id, input.actorId))
			: [];
		await tx
			.update(team)
			.set({ status: 'active', seats: input.seats, paidAt: t.paidAt ?? now, updatedAt: now })
			.where(eq(team.id, t.id));
		await saveBilling(tx, t.ownerUserId, input.billing, input.stripe.customerId);
		await startSubscription(
			t.ownerUserId,
			TEAM_SUBSCRIPTION_PLAN,
			input.billing.interval ?? 'month',
			now,
			tx,
			input.stripe
		);
		await recordTeamEvent(
			{
				teamId: t.id,
				kind: 'checkout',
				actorId: actor?.id ?? null,
				details: { seats: input.seats, previousSeats: t.seats, from: teamState(t, now) }
			},
			tx
		);
	});
}

/** Stripe's page for the open invoice of the admin's team, or null (simulated, or nothing due). */
export async function teamPaymentPageUrl(adminId: string): Promise<string | null> {
	const m = await adminOf(adminId);
	return paymentPageUrl(m.t.ownerUserId);
}

/**
 * Development tool, for admins of a paid team: the renewal charge fails now. A team paid
 * before simulated billing existed gets its first period first. Returns whether it failed.
 */
export async function simulateTeamFailedPayment(
	adminId: string,
	now = new Date()
): Promise<boolean> {
	if (!teamPlans()) throw new TeamError('disabled', 'There is no checkout on this installation');
	const m = await adminOf(adminId);
	if (m.t.status !== 'active') return false;
	if (!(await getSubscription(m.t.ownerUserId))) {
		await startSubscription(m.t.ownerUserId, TEAM_SUBSCRIPTION_PLAN, 'month', now);
	}
	const failed = await simulateFailedPayment(m.t.ownerUserId, now);
	if (failed) await recordTeamEvent({ teamId: m.t.id, kind: 'payment_failed', actorId: null });
	return failed;
}

/**
 * An admin fixes a failed payment of the team (simulated): it goes through and a new period
 * starts. After day 14 the subscription has ended, and the checkout brings the team back.
 */
export async function retryTeamPayment(adminId: string, now = new Date()): Promise<boolean> {
	if (!teamPlans()) throw new TeamError('disabled', 'There is no checkout on this installation');
	const m = await adminOf(adminId);
	const recovered = await retryPayment(m.t.ownerUserId, now);
	if (recovered) {
		await recordTeamEvent({ teamId: m.t.id, kind: 'payment_recovered', actorId: adminId });
	}
	return recovered;
}

/** The team space as a zip of markdown files, for admins. Works in every state, read-only included. */
export async function exportTeamSpace(
	adminId: string
): Promise<{ zip: Uint8Array; filename: string }> {
	const m = await adminOf(adminId);
	const slug =
		m.t.name
			.normalize('NFD')
			.replace(/\p{Diacritic}/gu, '')
			.replace(/[^A-Za-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.toLowerCase() || 'team';
	const root = `${slug}-${new Date().toISOString().slice(0, 10)}`;
	const zip = await exportNotebook(m.t.ownerUserId, root, { within: m.folderPath });
	await recordTeamEvent({ teamId: m.t.id, kind: 'space_exported', actorId: adminId });
	return { zip, filename: `${root}.zip` };
}

/** The latest events of the admin's team, newest first. */
export async function recentTeamEvents(adminId: string, limit = 50): Promise<TeamEvent[]> {
	const m = await adminOf(adminId);
	return listTeamEvents(m.t.id, { limit });
}

/** The whole audit log as CSV, for admins. The export itself is recorded afterwards. */
export async function exportTeamEvents(
	adminId: string
): Promise<{ csv: string; filename: string }> {
	const m = await adminOf(adminId);
	const csv = teamEventsCsv(await listTeamEvents(m.t.id, { order: 'asc' }));
	await recordTeamEvent({ teamId: m.t.id, kind: 'audit_exported', actorId: adminId });
	return { csv, filename: `team-audit-${new Date().toISOString().slice(0, 10)}.csv` };
}

// ---------------------------------------------------------------- recycle bin and history

/** Notes of the team space are restored by admins, and never while the team is read-only. */
function assertCanRestore(m: Membership): void {
	if (teamState(m.t) === 'ended') {
		throw new TeamError('ended', 'The trial has ended: choose a plan to restore notes');
	}
}

/** The owner's path of a note of the space, from its path inside the space. */
function ownerPathOf(m: Membership, path: string): string {
	return `${m.folderPath}/${normalizeNotePath(path)}`;
}

function insideSpace(m: Membership, ownerPath: string): string {
	return ownerPath.slice(m.folderPath.length + 1);
}

/** Names for the people behind a log, falling back to their emails. Admins only. */
async function labelsOf(ids: (string | null)[]): Promise<Map<string, string>> {
	const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
	if (wanted.length === 0) return new Map();
	const rows = await db
		.select({ id: user.id, name: user.name, email: user.email })
		.from(user)
		.where(inArray(user.id, wanted));
	return new Map(rows.map((r) => [r.id, r.name?.trim() || r.email]));
}

export interface TeamTrashItem {
	id: string;
	/** Path inside the team space. */
	path: string;
	deletedAt: Date;
	/** Who deleted it, and through which connection. */
	deletedBy: string | null;
	via: string | null;
	size: number;
}

/** The recycle bin of the team space, for admins: what was deleted, when and by whom. */
export async function listTeamTrash(adminId: string): Promise<TeamTrashItem[]> {
	const m = await adminOf(adminId);
	// Admins audit the space: they see which connection of a member made each change.
	const items = await listTrash(m.t.ownerUserId, { within: m.folderPath, others: 'named' });
	const labels = await labelsOf(items.map((i) => i.deletedById));
	return items.map((i) => ({
		id: i.id,
		path: insideSpace(m, i.path),
		deletedAt: i.deletedAt,
		deletedBy: i.deletedById ? (labels.get(i.deletedById) ?? null) : null,
		via: i.deletedBy,
		size: i.size
	}));
}

/**
 * Brings a deleted note of the team space back, as `note_restored` or `skill_restored` in the
 * audit log. When its path is taken again, it comes back with " (restored)" in its name.
 * Returns the path inside the space.
 */
export async function restoreTeamTrash(adminId: string, noteId: string): Promise<{ path: string }> {
	// The note's turn comes before the transaction (`turns.ts`).
	return inTurn([noteKey(noteId)], async () => {
		// The lock on the space's folders comes before the team's row: a folder delete or rename
		// holds it while its versions and its audit rows wait for that row.
		const space = (await adminOf(adminId)).t.ownerUserId;
		return inOwnerFolders(space, 'shared', async (tx) => {
			const m = await adminOf(adminId, tx, true);
			// The admin went from one team to another meanwhile: the lock is that of the first one.
			if (m.t.ownerUserId !== space) {
				throw new TeamError('forbidden', 'Only team admins can do this');
			}
			assertCanRestore(m);
			const { path } = await restoreFromTrash(m.t.ownerUserId, noteId, {
				actorId: adminId,
				within: m.folderPath,
				tx
			});
			// The team's rows are locked, but a trial can end while the restore waits for the note.
			assertCanRestore(m);
			return { path: insideSpace(m, path) };
		});
	});
}

export interface TeamVersion extends Omit<VersionSummary, 'actorUserId' | 'connectionName'> {
	actor: string | null;
	via: string | null;
}

/** Every version of a note of the team space, newest first, for admins. `path` is inside the space. */
export async function listTeamNoteVersions(
	adminId: string,
	path: string
): Promise<{ path: string; versions: TeamVersion[] }> {
	const m = await adminOf(adminId);
	const versions = await listVersions(m.t.ownerUserId, ownerPathOf(m, path), 'named');
	const labels = await labelsOf(versions.map((v) => v.actorUserId));
	return {
		path: normalizeNotePath(path),
		versions: versions.map(({ actorUserId, connectionName, ...v }) => ({
			...v,
			path: insideSpace(m, v.path),
			actor: actorUserId ? (labels.get(actorUserId) ?? null) : null,
			via: connectionName
		}))
	};
}

export async function getTeamNoteVersion(
	adminId: string,
	path: string,
	version: number
): Promise<ShownVersion> {
	const m = await adminOf(adminId);
	return getVersion(m.t.ownerUserId, ownerPathOf(m, path), version);
}

/** Makes an earlier version of a team note current again, as a new version recorded in the audit log. */
export async function restoreTeamNoteVersion(
	adminId: string,
	path: string,
	version: number
): Promise<{ version: number }> {
	// The note's turn comes before the transaction (`turns.ts`).
	const before = await adminOf(adminId);
	const at = ownerPathOf(before, path);
	const { restored } = await transactionAt(before.t.ownerUserId, at, async (tx, turn) => {
		const m = await adminOf(adminId, tx, true);
		assertCanRestore(m);
		const done = await restoreVersion(m.t.ownerUserId, ownerPathOf(m, path), version, {
			actorId: adminId,
			tx,
			turn
		});
		assertCanRestore(m);
		return done;
	});
	await parseRestored(restored, adminId);
	return { version: restored.version };
}

/**
 * The path inside the space of a note the admin sees in their notebook, or null when the person
 * is not an admin of that team or the path is not in the team space.
 */
export async function teamNoteHistoryPath(
	adminId: string,
	mountedPath: string
): Promise<string | null> {
	const m = await membershipOf(adminId);
	if (!m || m.role !== 'admin') return null;
	return mountAt([{ mount: m.mountName }], mountedPath)?.inside || null;
}
