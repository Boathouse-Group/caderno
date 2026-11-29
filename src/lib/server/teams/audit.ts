/**
 * The team audit log. Membership, roles, invitations, revocations, exports and plan changes
 * are written by the teams module; changes to notes, skills and playbooks of the team space
 * are written here (a playbook is logged as a skill), inside the transaction of each version
 * (`recordVersion` in the notes service).
 */
import { asc, desc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { connection, folder, team, teamEvent, user } from '#lib/server/db/schema.ts';
import type { Scope } from '#lib/server/notes/scope.ts';
import { isLockedPath } from '#lib/server/skills/constants.ts';
import { isTeamOwnerId } from './state';

type Q = Pick<typeof db, 'select' | 'insert'>;

export const TEAM_EVENT_KINDS = [
	'team_created',
	'team_renamed',
	'trial_started',
	'trial_ended',
	'checkout',
	'payment_failed',
	'payment_recovered',
	'plan_lapsed',
	'invitation_sent',
	'invitation_cancelled',
	'invitation_accepted',
	'invitation_declined',
	'member_removed',
	'member_left',
	'role_changed',
	'connections_revoked',
	'note_created',
	'note_updated',
	'note_moved',
	'note_deleted',
	'note_restored',
	'skill_created',
	'skill_updated',
	'skill_moved',
	'skill_deleted',
	'skill_restored',
	'space_exported',
	'audit_exported'
] as const;
export type TeamEventKind = (typeof TEAM_EVENT_KINDS)[number];

export interface TeamEventInput {
	teamId: string;
	kind: TeamEventKind;
	/** Who did it; null for the system (a trial that ends, a payment that fails). */
	actorId: string | null;
	via?: string | null;
	subject?: string | null;
	details?: Record<string, string | number | null>;
}

async function actorLabel(q: Q, actorId: string | null): Promise<string | null> {
	if (!actorId) return null;
	const [row] = await q
		.select({ name: user.name, email: user.email })
		.from(user)
		.where(eq(user.id, actorId));
	if (!row) return null;
	return row.name?.trim() ? `${row.name.trim()} <${row.email}>` : row.email;
}

export async function recordTeamEvent(input: TeamEventInput, q: Q = db): Promise<void> {
	await q.insert(teamEvent).values({
		teamId: input.teamId,
		kind: input.kind,
		actorId: input.actorId,
		actorLabel: await actorLabel(q, input.actorId),
		via: input.via ?? null,
		subject: input.subject ?? null,
		details: input.details ?? {}
	});
}

const VERSION_KINDS = {
	create: 'created',
	update: 'updated',
	move: 'moved',
	delete: 'deleted',
	restore: 'restored'
} as const;

/**
 * Records a change to a note of a team space. Does nothing for every other notebook. A move
 * or a restore counts as a skill change when the old or the new path is a skill or a playbook.
 */
export async function recordTeamNoteChange(
	q: Q,
	scope: Scope,
	path: string,
	kind: keyof typeof VERSION_KINDS,
	previousPath?: string
): Promise<void> {
	if (!isTeamOwnerId(scope.userId)) return;
	const [t] = await q
		.select({ id: team.id, base: folder.path })
		.from(team)
		.innerJoin(folder, eq(folder.id, team.folderId))
		.where(eq(team.ownerUserId, scope.userId));
	if (!t) return;
	const within = (p: string) => (p.startsWith(`${t.base}/`) ? p.slice(t.base.length + 1) : p);
	const inside = within(path);
	const isSkill =
		isLockedPath(inside) || (previousPath !== undefined && isLockedPath(within(previousPath)));
	const [via] = scope.connectionId
		? await q
				.select({ name: connection.name })
				.from(connection)
				.where(eq(connection.id, scope.connectionId))
		: [];
	await recordTeamEvent(
		{
			teamId: t.id,
			kind: `${isSkill ? 'skill' : 'note'}_${VERSION_KINDS[kind]}` as TeamEventKind,
			actorId: scope.actorId ?? null,
			via: via?.name ?? null,
			subject: inside
		},
		q
	);
}

export type TeamEvent = typeof teamEvent.$inferSelect;

export async function listTeamEvents(
	teamId: string,
	opts: { limit?: number; order?: 'asc' | 'desc' } = {}
): Promise<TeamEvent[]> {
	const query = db
		.select()
		.from(teamEvent)
		.where(eq(teamEvent.teamId, teamId))
		.orderBy(
			opts.order === 'asc' ? asc(teamEvent.at) : desc(teamEvent.at),
			opts.order === 'asc' ? asc(teamEvent.id) : desc(teamEvent.id)
		);
	return opts.limit ? query.limit(opts.limit) : query;
}

/** One CSV field: quoted when needed, and never read as a formula by a spreadsheet. */
function csvField(value: string | null | undefined): string {
	let v = value ?? '';
	if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
	return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** The whole log, oldest first, as CSV (RFC 4180): time in UTC, event, who, via, subject, details. */
export function teamEventsCsv(events: TeamEvent[]): string {
	const header = ['time', 'event', 'actor', 'via', 'subject', 'details'];
	const lines = events.map((e) =>
		[
			e.at.toISOString(),
			e.kind,
			e.actorLabel ?? (e.actorId ? '' : 'system'),
			e.via ?? (e.actorId ? 'site' : ''),
			e.subject,
			Object.keys(e.details).length ? JSON.stringify(e.details) : ''
		]
			.map(csvField)
			.join(',')
	);
	return [header.join(','), ...lines].join('\r\n') + '\r\n';
}
