import { createHash } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { SIGNUP_ALLOW, SIGNUPS } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { instance, share, teamInvitation } from '#lib/server/db/schema.ts';
import { recordAdminAction } from '#lib/server/admin/log.ts';
import { plansEnabled } from '#lib/server/plans/plans.ts';
import { isTeamOwnerEmail } from '#lib/server/teams/state.ts';
import { isReviewAccount } from '#lib/server/review-account.ts';
import { allowListMatches, parseAllowList } from '#lib/schemas/instance.ts';
import type { SignupNotice } from '#lib/sign-in-text.ts';
import { accountExists, instanceState, isPendingAdmin, setupRequired } from './setup.ts';

export type SignupMode = 'open' | 'invite-only';

/**
 * The first value of who may sign up, from the configuration: open on the hosted service and
 * invite-only on a self-hosted install, unless SIGNUPS says. It holds until an admin saves the
 * sign-ups in the Admin tab.
 */
export function configuredSignupMode(): SignupMode {
	return SIGNUPS ?? (plansEnabled() ? 'open' : 'invite-only');
}

/** The first allow list, from SIGNUP_ALLOW, as written. */
export const configuredSignupAllow = SIGNUP_ALLOW ?? '';

export interface SignupSettings {
	mode: SignupMode;
	/** The allow list as the admin wrote it. */
	allowText: string;
	allow: string[];
	/** An admin saved them in the Admin tab: the configuration no longer counts. */
	saved: boolean;
	/** Identifies the values in force: the form sends it back, and a save refuses a stale one. */
	version: string;
}

/** The version of a mode and an allow list, which ignores the order, case and spacing of the list. */
export function signupsVersion(mode: SignupMode, allow: string[]): string {
	return createHash('sha256')
		.update(JSON.stringify([mode, [...new Set(allow)].sort()]))
		.digest('hex')
		.slice(0, 32);
}

/** The sign-ups changed after the form that is saving them was loaded. */
export class SignupsChangedError extends Error {
	constructor() {
		super('the sign-ups changed since the form was loaded');
	}
}

/** Who may sign up now: what an admin saved in the Admin tab, else the configuration. */
export async function signupSettings(): Promise<SignupSettings> {
	const state = await instanceState();
	const saved = state.signups !== null;
	const mode = (state.signups as SignupMode | null) ?? configuredSignupMode();
	const allowText = saved ? (state.signupAllow ?? '') : configuredSignupAllow;
	const allow = parseAllowList(allowText);
	return { mode, allowText, allow, saved, version: signupsVersion(mode, allow) };
}

/**
 * What a save of the sign-ups changed against the values in force before it, in counts only:
 * the log never names an address or a domain of the allow list.
 */
export function signupChanges(
	before: { mode: SignupMode; allow: string[] },
	after: { mode: SignupMode; allow: string[] }
): { mode: SignupMode; modeChanged: boolean; added: number; removed: number; total: number } {
	const old = new Set(before.allow);
	const now = new Set(after.allow);
	return {
		mode: after.mode,
		modeChanged: before.mode !== after.mode,
		added: [...now].filter((entry) => !old.has(entry)).length,
		removed: [...old].filter((entry) => !now.has(entry)).length,
		total: now.size
	};
}

/**
 * Saves who may sign up, with its row in the admin log, in one transaction. Every save writes
 * a row, one that changes nothing included. With `version` (what the form loaded), a save
 * refuses with `SignupsChangedError` when the values in force changed since: the form holds the
 * whole list, so an old one would write back an address an account deletion took out.
 */
export async function saveSignupSettings(
	actorId: string,
	input: { mode: SignupMode; allowText: string; version?: string }
): Promise<void> {
	await instanceState();
	const allow = [...new Set(parseAllowList(input.allowText))];
	await db.transaction(async (tx) => {
		const [row] = await tx
			.select({ signups: instance.signups, signupAllow: instance.signupAllow })
			.from(instance)
			.where(eq(instance.id, 1))
			.for('update');
		const saved = row?.signups != null;
		const before = {
			mode: saved ? (row.signups as SignupMode) : configuredSignupMode(),
			allow: parseAllowList(saved ? (row.signupAllow ?? '') : configuredSignupAllow)
		};
		if (
			input.version !== undefined &&
			input.version !== signupsVersion(before.mode, before.allow)
		) {
			throw new SignupsChangedError();
		}
		await tx
			.update(instance)
			.set({ signups: input.mode, signupAllow: allow.join(', '), updatedAt: new Date() })
			.where(eq(instance.id, 1));
		await recordAdminAction(tx, {
			actorId,
			action: 'signups_changed',
			details: signupChanges(before, { mode: input.mode, allow })
		});
	});
}

/**
 * What the sign-in page tells people who have no account yet. With invite-only sign-ups, the
 * hosted service says that it opens soon and a self-hosted install that accounts are by
 * invitation; with open sign-ups, nothing. It never depends on the address typed.
 */
export function signupNoticeFor(mode: SignupMode, hosted: boolean = plansEnabled()): SignupNotice {
	if (mode !== 'invite-only') return null;
	return hosted ? 'opening-soon' : 'by-invitation';
}

/** The sign-in page's notice for the sign-ups in force. */
export async function signupNotice(): Promise<SignupNotice> {
	return signupNoticeFor((await signupSettings()).mode);
}

async function invitedByMember(email: string): Promise<boolean> {
	const wanted = email.trim().toLowerCase();
	const [pending] = await db
		.select({ id: share.id })
		.from(share)
		.where(and(eq(share.granteeEmail, wanted), isNull(share.granteeId)))
		.limit(1);
	if (pending) return true;
	const [invited] = await db
		.select({ id: teamInvitation.id })
		.from(teamInvitation)
		.where(eq(teamInvitation.email, wanted))
		.limit(1);
	return invited !== undefined;
}

/**
 * Whether a new account may be created for this address. During setup, only the account the
 * wizard is signing in. Invite-only: people a member shared a folder with or invited to a
 * team, and the allow list. Never an address of a team space's owner account.
 */
export async function mayCreateAccount(email: string): Promise<boolean> {
	if (isTeamOwnerEmail(email)) return false;
	if (isReviewAccount(email)) return true;
	if (await setupRequired()) return isPendingAdmin(email);
	const signups = await signupSettings();
	if (signups.mode === 'open') return true;
	if (allowListMatches(signups.allow, email)) return true;
	return invitedByMember(email);
}

/** Why a new account is refused: no proof of the email, or sign-ups closed to it. */
export type AccountRefusal = 'email_unverified' | 'signup_closed';

/**
 * The rule every new account passes, whatever creates it: a magic link (which proves the
 * email), a sign-in provider (which must say it verified the email) or the setup wizard.
 * Passkeys never create accounts.
 */
export async function accountRefusal(candidate: {
	email: string;
	emailVerified?: boolean | null;
}): Promise<AccountRefusal | null> {
	if (!(await mayCreateAccount(candidate.email))) return 'signup_closed';
	if (candidate.emailVerified !== true) return 'email_unverified';
	return null;
}

/** A sign-in link goes to existing accounts, and to new addresses that may create one. */
export async function maySendSignInLink(email: string): Promise<boolean> {
	// Nobody signs in as the account that owns a team space.
	if (isTeamOwnerEmail(email)) return false;
	return (await accountExists(email)) || mayCreateAccount(email);
}
