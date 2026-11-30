/**
 * The notes view's cheap check: a short stamp of what a person can see on the site, which
 * changes whenever a note or folder they can see is created, changed, moved or deleted, or a
 * favourite, a recycle-bin note or a share waiting for their answer changes. The page reloads
 * its tree and lists only when the stamp changes.
 */
import { createHash } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { mountsForScope } from '#lib/server/sharing/sharing.ts';
import { siteScope } from './scope';

/**
 * One part of the notebook view: the person's own notebook (`base` null), or one mount, limited
 * to its folder and outside the owner's private folders, as `scopeInMount` sees it. Nothing
 * outside the part reaches its numbers, so a recipient never learns when the owner writes
 * elsewhere. The person's favourites count only through the notes this part lets them see.
 */
function part(index: number, userId: string, ownerId: string, base: string | null): SQL {
	const notes =
		base === null
			? sql`n.owner_id = ${ownerId} and n.deleted_at is null`
			: sql`n.owner_id = ${ownerId} and n.deleted_at is null
				and starts_with(n.path, ${`${base}/`})
				and not exists (select 1 from folder p where p.owner_id = n.owner_id and p.is_private
					and starts_with(n.path, p.path || '/'))`;
	const folders =
		base === null
			? sql`f.owner_id = ${ownerId}`
			: sql`f.owner_id = ${ownerId}
				and (f.path = ${base} or starts_with(f.path, ${`${base}/`}))
				and not exists (select 1 from folder p where p.owner_id = f.owner_id and p.is_private
					and (f.path = p.path or starts_with(f.path, p.path || '/')))`;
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
 * What belongs to the person alone: the notes in their recycle bin, and the shares waiting for
 * their answer, as "Shared with me" lists them (a folder the owner made private is not shown).
 */
function personal(userId: string): SQL {
	return sql`select t.count as bin, t.ids as bin_ids, t.newest as bin_newest,
		s.count as invitations, s.ids as invitation_ids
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
}

/**
 * The stamp of the person's notebook view: for the own notebook and for each accepted share and
 * team space, the newest `updated_at` and the counts of live notes and of folders, plus each
 * mount's id, name and access. Two sums make it independent of clocks: the notes' versions
 * (every write and move adds one) and a hash of the folders' paths and marks (a rename,
 * a move or a new mark changes it). Hashes of the person's favourite notes they can see, of the
 * notes in their recycle bin and of their pending share invitations cover the rest. One query
 * for the mounts, and two for the numbers, run together.
 */
export async function notebookStamp(userId: string): Promise<string> {
	const mounts = await mountsForScope(siteScope(userId));
	const parts = [
		part(0, userId, userId, null),
		...mounts.map((m, i) => part(i + 1, userId, m.ownerId, m.folderPath))
	];
	const [rows, mine] = await Promise.all([
		db.execute<PartRow>(sql.join(parts, sql` union all `)),
		db.execute<PersonalRow>(personal(userId))
	]);
	const byPart = new Map([...rows].map((r) => [Number(r.part), r]));
	const text = ['own', ...mounts.map((m) => `${m.kind}:${m.shareId}:${m.mount}:${m.access}`)].map(
		(label, i) => {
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
		}
	);
	const [own] = [...mine];
	text.push(
		[
			'personal',
			own?.bin,
			own?.bin_ids,
			own?.bin_newest,
			own?.invitations,
			own?.invitation_ids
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
