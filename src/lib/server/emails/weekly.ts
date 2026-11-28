/**
 * Flow B: the weekly summary, Monday at 08:30 in Lisbon, only to people whose assistant
 * created or edited notes of their own notebook during the seven days before.
 */
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { flowSettings } from './flows';
import { currentWeeklySlot } from './schedule';
import { noteUrl, sendFlowEmail, type Link } from './send';

const WEEK_MS = 7 * 24 * 3600 * 1000;

/** Notes in a private folder never appear in an email. `n` is the note alias. */
export const notInPrivateFolder = sql.raw(
	`not exists (select 1 from folder f where f.owner_id = n.owner_id and f.is_private and starts_with(n.path, f.path || '/'))`
);

export function noteLinks(paths: string[]): Link[] {
	return paths.map((p) => ({ label: p.replace(/\.md$/i, ''), url: noteUrl(p) }));
}

interface WeekActivity extends Record<string, unknown> {
	user_id: string;
	created: number;
	edited: number;
}

/** With `userId`, only that person. */
export async function runWeeklySummary(now: Date, userId?: string): Promise<number> {
	const s = flowSettings();
	if (!s.enabled('B1')) return 0;
	const slot = currentWeeklySlot(now);
	if (!slot) return 0;
	const since = new Date(slot.at.getTime() - WEEK_MS).toISOString();
	const until = slot.at.toISOString();
	const key = `B1:${slot.monday}`;
	const consent =
		s.category('B1') === 'marketing'
			? sql`and exists (select 1 from email_preference p where p.user_id = c.user_id and p.marketing)`
			: sql``;
	// Versions written through one of the person's own connections, in their own notebook.
	const rows = await db.execute<WeekActivity>(sql`
		select c.user_id,
			count(distinct v.note_id) filter (where v.kind = 'create')::int as created,
			count(distinct v.note_id) filter (
				where v.kind = 'update' and not exists (
					select 1 from note_version v2 where v2.note_id = v.note_id and v2.kind = 'create'
						and v2.created_at >= ${since} and v2.created_at < ${until}
				)
			)::int as edited
		from note_version v
		join connection c on c.id = v.connection_id
		join note n on n.id = v.note_id and n.owner_id = c.user_id
		where v.created_at >= ${since} and v.created_at < ${until}
			and v.kind in ('create', 'update')
			and ${notInPrivateFolder}
			and not exists (select 1 from email_log l where l.user_id = c.user_id and l.key = ${key})
			${consent}
			${userId ? sql`and c.user_id = ${userId}` : sql``}
		group by c.user_id`);

	let sent = 0;
	for (const row of rows) {
		const [recent, [tasks]] = await Promise.all([
			db.execute<{ path: string }>(sql`
				select n.path from note_version v
				join connection c on c.id = v.connection_id
				join note n on n.id = v.note_id and n.owner_id = c.user_id
				where c.user_id = ${row.user_id} and v.created_at >= ${since} and v.created_at < ${until}
					and n.deleted_at is null and ${notInPrivateFolder}
				group by n.id, n.path
				order by max(v.created_at) desc
				limit 3`),
			db.execute<{ open: number }>(sql`
				select coalesce(sum((select count(*) from regexp_matches(n.content, '^\\s*[-*+] \\[ \\]', 'gn'))), 0)::int as open
				from note n
				where n.owner_id = ${row.user_id} and n.deleted_at is null and n.is_template = false
					and ${notInPrivateFolder}`)
		]);
		const ok = await sendFlowEmail(row.user_id, 'B1', {
			key,
			params: { created: row.created, edited: row.edited, tasks: tasks?.open ?? 0 },
			links: noteLinks(recent.map((r) => r.path))
		});
		if (ok) sent++;
	}
	return sent;
}
