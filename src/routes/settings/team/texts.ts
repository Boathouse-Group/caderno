import { m } from '#lib/paraglide/messages.js';
import type { Proration } from '#lib/billing/proration.ts';
import { formatMoney } from '#lib/format.ts';
import { MAX_NOTE_KB } from '#lib/notes/limits.ts';

/**
 * The adjustment of a change of seats in words: the share of the period left, and the
 * amount when the hosted pricing gives one (no amounts live in the repository).
 */
export function prorationText(p: Proration, currency: string | null): string {
	const count = Math.abs(p.seatDelta);
	const days = { days: p.remainingDays, total: p.periodDays };
	if (count === 0) return m.team_seats_prorate_same();
	const amount = p.amount !== null && currency ? formatMoney(Math.abs(p.amount), currency) : null;
	if (p.seatDelta > 0) {
		return amount
			? m.team_seats_prorate_add_amount({ count, amount, ...days })
			: m.team_seats_prorate_add({ count, ...days });
	}
	return amount
		? m.team_seats_prorate_remove_amount({ count, amount, ...days })
		: m.team_seats_prorate_remove({ count, ...days });
}

/** One line for each refusal of the teams module (`TeamError` codes), or null for others. */
export function teamErrorText(code: string | undefined | null): string | null {
	const texts: Record<string, () => string> = {
		disabled: m.team_error_disabled,
		in_team: m.team_error_in_team,
		trial_used: m.team_error_trial_used,
		seats: m.team_error_seats,
		not_found: m.team_error_not_found,
		forbidden: m.team_error_forbidden,
		last_admin: m.team_error_last_admin,
		exists: m.team_error_exists,
		ended: m.team_error_ended,
		self: m.team_error_self,
		limit: m.team_error_limit,
		closed: m.team_error_closed,
		invalid: m.team_name_invalid,
		too_large: () => m.notes_too_large({ kb: MAX_NOTE_KB }),
		storage_full: m.storage_full_shared,
		busy: m.notes_action_busy,
		limited: m.rate_limited
	};
	const text = code ? texts[code] : undefined;
	return text ? text() : null;
}

const EVENT_TEXTS: Record<string, () => string> = {
	team_created: m.team_event_team_created,
	team_renamed: m.team_event_team_renamed,
	trial_started: m.team_event_trial_started,
	trial_ended: m.team_event_trial_ended,
	checkout: m.team_event_checkout,
	payment_failed: m.team_event_payment_failed,
	payment_recovered: m.team_event_payment_recovered,
	plan_lapsed: m.team_event_plan_lapsed,
	invitation_sent: m.team_event_invitation_sent,
	invitation_cancelled: m.team_event_invitation_cancelled,
	invitation_accepted: m.team_event_invitation_accepted,
	invitation_declined: m.team_event_invitation_declined,
	member_removed: m.team_event_member_removed,
	member_left: m.team_event_member_left,
	role_changed: m.team_event_role_changed,
	connections_revoked: m.team_event_connections_revoked,
	note_created: m.team_event_note_created,
	note_updated: m.team_event_note_updated,
	note_moved: m.team_event_note_moved,
	note_deleted: m.team_event_note_deleted,
	note_restored: m.team_event_note_restored,
	skill_created: m.team_event_skill_created,
	skill_updated: m.team_event_skill_updated,
	skill_moved: m.team_event_skill_moved,
	skill_deleted: m.team_event_skill_deleted,
	skill_restored: m.team_event_skill_restored,
	folder_created: m.team_event_folder_created,
	folder_renamed: m.team_event_folder_renamed,
	folder_moved: m.team_event_folder_moved,
	folder_deleted: m.team_event_folder_deleted,
	space_exported: m.team_event_space_exported,
	audit_exported: m.team_event_audit_exported
};

/**
 * What an audit event says, in the reader's language. A member who left because their
 * account was deleted reads differently.
 */
export function teamEventText(kind: string, accountDeleted = false): string {
	if (kind === 'member_left' && accountDeleted) return m.team_event_member_left_deleted();
	return EVENT_TEXTS[kind]?.() ?? kind;
}

const DONE_TEXTS: Record<string, () => string> = {
	joined: m.team_done_joined,
	left: m.team_done_left,
	removed: m.team_done_removed,
	revoked: m.team_done_revoked,
	role: m.team_done_role,
	cancelled: m.team_done_cancelled,
	declined: m.team_done_declined,
	renamed: m.team_done_renamed,
	note_restored: m.team_done_note_restored,
	payment_recovered: m.team_done_payment_recovered,
	payment_failed: m.team_done_payment_failed
};

/** Confirmation of an administration action. */
export function teamDoneText(done: string | undefined | null): string | null {
	return done ? (DONE_TEXTS[done]?.() ?? null) : null;
}
