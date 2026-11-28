/**
 * Flow E1 to E3: the assistant has been quiet for 14, 30 and 60 days. Activity is the last
 * use of any of the person's connections; a new call starts a new episode, so the emails
 * stop as soon as the assistant is back and can come again after another quiet spell.
 */
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { flowSettings, HOUR_MS, inWindow, LATE_HOURS, type EmailId } from './flows';
import { sendFlowEmail } from './send';
import { noteLinks, notInPrivateFolder } from './weekly';

const STEPS: EmailId[] = ['E1', 'E2', 'E3'];

/** With `userId`, only that person. */
export async function runInactivityEmails(now: Date, userId?: string): Promise<number> {
	const s = flowSettings();
	const steps = STEPS.filter((id) => s.enabled(id));
	if (steps.length === 0) return 0;
	const delays = steps.map((id) => s.delayHours(id));
	const newest = new Date(now.getTime() - Math.min(...delays) * HOUR_MS).toISOString();
	const oldest = new Date(
		now.getTime() - (Math.max(...delays) + LATE_HOURS) * HOUR_MS
	).toISOString();
	const marketingOnly = steps.every((id) => s.category(id) === 'marketing');
	const consent = marketingOnly
		? sql`and exists (select 1 from email_preference p where p.user_id = c.user_id and p.marketing)`
		: sql``;
	const rows = await db.execute<{ user_id: string; last: string }>(sql`
		select c.user_id, max(c.last_used_at) as last
		from connection c
		where c.last_used_at is not null ${consent} ${userId ? sql`and c.user_id = ${userId}` : sql``}
		group by c.user_id
		having max(c.last_used_at) <= ${newest} and max(c.last_used_at) > ${oldest}`);

	let sent = 0;
	for (const row of rows) {
		const last = new Date(row.last);
		for (const id of steps) {
			if (!inWindow(now, new Date(last.getTime() + s.delayHours(id) * HOUR_MS))) continue;
			const recent =
				id === 'E1'
					? await db.execute<{ path: string }>(sql`
						select n.path from note n
						where n.owner_id = ${row.user_id} and n.deleted_at is null and n.is_template = false
							and ${notInPrivateFolder}
						order by n.updated_at desc
						limit 3`)
					: [];
			const ok = await sendFlowEmail(row.user_id, id, {
				key: `${id}:${last.toISOString()}`,
				links: noteLinks(recent.map((r) => r.path))
			});
			if (ok) sent++;
		}
	}
	return sent;
}
