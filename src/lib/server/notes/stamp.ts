/**
 * The notes view's cheap check: a short stamp of what a person can see on the site, which
 * changes whenever a note or folder they can see is created, changed, moved or deleted, or a
 * favourite, a recycle-bin note or a share waiting for their answer changes. The page reloads
 * its tree and lists only when the stamp changes.
 */
import { createHash } from 'node:crypto';
import { and, sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { siteMountPath } from '#lib/notes/mount-path.ts';
import { mountsForScope, scopeInMount } from '#lib/server/sharing/sharing.ts';
import { siteScope, type Scope } from './scope';
import { placeFilters } from './service';

/**
 * One part of the notebook view: the person's own notebook, or one mount as `scopeInMount` sees
 * it, limited to its folder and outside the owner's private folders, by the same rule as every
 * read (`placeFilters`). Nothing outside the part reaches its numbers, so a recipient never
 * learns when the owner writes elsewhere. The person's favourites count only through the notes
 * this part lets them see. A folder counts where a note inside it would (`path || '/'`).
 */
function part(index: number, userId: string, scope: Scope, where: (path: SQL) => SQL[]): SQL {
	const notes = and(
		sql`n.owner_id = ${scope.userId} and n.deleted_at is null`,
		...where(sql`n.path`)
	)!;
	const folders = and(sql`f.owner_id = ${scope.userId}`, ...where(sql`(f.path || '/')`))!;
	return sql`select ${index}::int as part,
		n.newest as notes_newest, n.count as notes, n.versions as versions,
		f.newest as folders_newest, f.count as folders, f.shape as shape,
		v.marks as favourites
		from (select max(n.updated_at)::text as newest, count(*)::text as count,
				coalesce(sum(n.version), 0)::text as versions
			from note n where ${notes}) n,
		(select max(f.updated_at)::text as newest, count(*)::text as count,
				coalesce(sum(hashtext(f.path || ':' || f.is_private::text || f.is_protected::text)), 0)::text
					as shape
			from folder f where ${folders}) f,
		(select coalesce(sum(hashtext(n.id::text)), 0)::text as marks
			from note n join favourite fav on fav.note_id = n.id and fav.user_id = ${userId}
			where ${notes}) v`;
}

interface PartRow extends Record<string, unknown> {
	part: number;
	notes_newest: string | null;
	notes: string;
	versions: string;
	folders_newest: string | null;
	folders: string;
	shape: string;
	favourites: string;
}

/**
 * What belongs to the person alone: the notes in their recycle bin, the shares waiting for
 * their answer, as "Shared with me" lists them (a folder the owner made private is not shown),
 * and the onboarding milestones the start page shows, which an assistant's first call or
 * another tab can reach without changing a note (no row reads as none reached, so a milestone
 * the page does not show never moves the stamp), and the order of the sidebar, which another
 * device can change.
 */
function personal(userId: string): SQL {
	return sql`select t.count as bin, t.ids as bin_ids, t.newest as bin_newest,
		s.count as invitations, s.ids as invitation_ids,
		(select concat_ws(':', m.first_call_at is not null, m.activated_at is not null,
				coalesce(m.template_used, ''), coalesce(m.first_agent_note_path, ''))
			from (select 1) one left join user_milestone m on m.user_id = ${userId}) as milestones,
		coalesce((select concat_ws(':', p.note_order, p.folder_position)
			from notebook_preference p where p.user_id = ${userId}), 'name:first') as tree_order
		from (select count(*)::text as count, coalesce(sum(hashtext(n.id::text)), 0)::text as ids,
				max(n.deleted_at)::text as newest
			from note n where n.owner_id = ${userId} and n.deleted_at is not null) t,
		(select count(*)::text as count, coalesce(sum(hashtext(s.id::text)), 0)::text as ids
			from share s join folder f on f.id = s.folder_id
			where s.grantee_id = ${userId} and s.status = 'pending' and not f.is_private) s`;
}

interface PersonalRow extends Record<string, unknown> {
	bin: string;
	bin_ids: string;
	bin_newest: string | null;
	invitations: string;
	invitation_ids: string;
	milestones: string | null;
	tree_order: string;
}

/**
 * The stamp of the person's notebook view: for the own notebook and for each accepted share and
 * team space, the newest `updated_at` and the counts of live notes and of folders, plus each
 * mount's id, path and access. Two sums make it independent of clocks: the notes' versions
 * (every write and move adds one) and a hash of the folders' paths and marks (a rename,
 * a move or a new mark changes it). Hashes of the person's favourite notes they can see, of the
 * notes in their recycle bin and of their pending share invitations, and the start page's
 * milestones and the order of the sidebar, cover the rest. Two queries for the mounts (shares,
 * team space), one for the private folders of the mounts' owners only when there are mounts, one
 * for the numbers of every part and one for the personal ones.
 */
export async function notebookStamp(userId: string): Promise<string> {
	const site = siteScope(userId);
	const mounts = await mountsForScope(site);
	const scopes = [site, ...mounts.map((m) => scopeInMount(site, m))];
	const [rows, mine] = await Promise.all([
		placeFilters(scopes).then((filters) =>
			db.execute<PartRow>(
				sql.join(
					scopes.map((scope, i) => part(i, userId, scope, filters[i])),
					sql` union all `
				)
			)
		),
		db.execute<PersonalRow>(personal(userId))
	]);
	const byPart = new Map([...rows].map((r) => [Number(r.part), r]));
	const text = [
		'own',
		...mounts.map((m) => `${m.kind}:${m.shareId}:${siteMountPath(m)}:${m.access}`)
	].map((label, i) => {
		const r = byPart.get(i);
		return [
			label,
			r?.notes_newest,
			r?.notes,
			r?.versions,
			r?.folders_newest,
			r?.folders,
			r?.shape,
			r?.favourites
		].join('|');
	});
	const [own] = [...mine];
	text.push(
		[
			'personal',
			own?.bin,
			own?.bin_ids,
			own?.bin_newest,
			own?.invitations,
			own?.invitation_ids,
			own?.milestones,
			own?.tree_order
		].join('|')
	);
	return createHash('sha256').update(text.join('\n')).digest('base64url').slice(0, 22);
}

const taken = new WeakMap<object, Promise<string>>();

/**
 * The stamp of this request, taken once for its `locals`. The layout returns it, and the layout
 * and every page load of the notebook view await it before they read, so nothing they show is
 * older than the stamp the page holds: a write in between only brings one more reload.
 */
export function requestStamp(locals: App.Locals, userId: string): Promise<string> {
	let stamp = taken.get(locals);
	if (!stamp) {
		stamp = notebookStamp(userId);
		taken.set(locals, stamp);
	}
	return stamp;
}
