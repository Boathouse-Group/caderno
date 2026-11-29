import { m } from '#lib/paraglide/messages.js';
import { formatDate } from '#lib/format.ts';

/** A plan's name in the reader's language; the plan id when it has none. */
export function planLabel(id: string): string {
	const names: Record<string, () => string> = {
		free: m.plan_name_free,
		personal: m.plan_name_personal,
		team: m.plan_name_team
	};
	return names[id]?.() ?? id;
}

/** What an action that did not go through says, by its error code. */
export function adminErrorText(code: string): string {
	const texts: Record<string, () => string> = {
		not_found: m.admin_error_not_found,
		admin_account: m.admin_error_admin_account,
		email_mismatch: m.admin_error_email_mismatch,
		plan: m.admin_error_plan,
		invalid: m.admin_error_invalid,
		allow: m.instance_allow_invalid,
		signups_changed: m.admin_error_signups_changed,
		no_account: m.admin_error_no_account,
		already_admin: m.admin_error_already_admin,
		not_admin: m.admin_error_not_admin,
		last_admin: m.admin_error_last_admin,
		configured: m.admin_error_configured,
		suspended: m.admin_error_suspended,
		team_space: m.admin_refusal_team_space,
		instance_admin: m.admin_refusal_instance_admin,
		shared_folders: m.admin_refusal_shared_folders,
		ambiguous: m.admin_refusal_ambiguous
	};
	return (texts[code] ?? m.admin_error_invalid)();
}

/** The deletion's refusals: a team's last admin reads differently from the tab's own. */
export function deletionRefusalText(code: string): string {
	return code === 'last_admin' ? m.admin_refusal_last_admin() : adminErrorText(code);
}

const ACTIONS: Record<string, () => string> = {
	admin_added: m.admin_log_admin_added,
	admin_removed: m.admin_log_admin_removed,
	plan_changed: m.admin_log_plan_changed,
	account_suspended: m.admin_log_account_suspended,
	account_reactivated: m.admin_log_account_reactivated,
	sessions_ended: m.admin_log_sessions_ended,
	connections_revoked: m.admin_log_connections_revoked,
	account_deleted: m.admin_log_account_deleted,
	signups_changed: m.admin_log_signups_changed,
	instance_settings_saved: m.admin_log_instance_settings_saved
};

export function adminActionText(action: string): string {
	return ACTIONS[action]?.() ?? action;
}

/** The groups of settings a save of the installation's settings can change. */
const GROUPS: Record<string, () => string> = {
	address: m.admin_log_group_address,
	name: m.admin_log_group_name,
	signups: m.admin_log_group_signups,
	teams: m.admin_log_group_teams,
	smtp: m.admin_log_group_smtp,
	provider: m.admin_log_group_provider
};

type Details = Record<string, string | number | boolean | null>;

/** The safe details of a log row, in words; null when there is nothing to add. */
export function adminDetailsText(action: string, details: Details): string | null {
	switch (action) {
		case 'plan_changed': {
			const plan = planLabel(String(details.plan ?? ''));
			return typeof details.endsAt === 'string'
				? m.admin_account_plan_until({ plan, date: formatDate(details.endsAt) })
				: plan;
		}
		case 'account_deleted':
			return typeof details.notes === 'number' && typeof details.connections === 'number'
				? m.admin_log_deleted_counts({ notes: details.notes, connections: details.connections })
				: null;
		case 'sessions_ended':
			return String(details.sessions ?? 0);
		case 'connections_revoked':
			return String(details.connections ?? 0);
		case 'signups_changed':
			return signupsText(details);
		case 'admin_added':
		case 'admin_removed':
			if (details.source === 'configuration') return m.admin_admin_source_configuration();
			if (details.source === 'setup') return m.admin_admin_source_setup();
			return null;
		case 'instance_settings_saved': {
			const names = String(details.groups ?? '')
				.split(',')
				.map((group) => GROUPS[group]?.())
				.filter(Boolean);
			return names.length > 0 ? names.join(', ') : m.admin_log_nothing_changed();
		}
		default:
			return null;
	}
}

/**
 * A save of the sign-ups: the mode in force, what changed in counts, or that nothing did.
 * Rows written before the counts existed show the mode only.
 */
function signupsText(details: Details): string {
	const mode = details.mode === 'open' ? m.admin_log_open() : m.instance_signups_invite();
	if (typeof details.added !== 'number' || typeof details.removed !== 'number') return mode;
	const parts = [details.modeChanged ? m.admin_log_signups_mode_changed({ mode }) : mode];
	if (details.added > 0 || details.removed > 0) {
		parts.push(
			m.admin_log_signups_allow({
				added: details.added,
				removed: details.removed,
				total: Number(details.total ?? 0)
			})
		);
	} else if (!details.modeChanged) {
		parts.push(m.admin_log_nothing_changed());
	}
	return parts.join(' · ');
}
