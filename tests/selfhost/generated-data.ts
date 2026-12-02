/**
 * Generated data for the restore test: people, notes with versions, folders shared and
 * accepted between people, and notes in the recycle bin. Nothing comes from a real notebook.
 */

export const PEOPLE = 200;
export const NOTES_PER_PERSON = 25;
export const VERSIONS_PER_NOTE = 3;

/** The address of generated person `i` (1 to `PEOPLE`). */
export const personEmail = (i: number) => `person-${i}@example.test`;

/**
 * The text of note `j` of person `i`: a heading, a wikilink and a tag, then about 2.3 KB of
 * words of 3 to 8 characters taken from a hash, so the text compresses about as little as
 * prose and the search column holds many words.
 */
const noteText = (i: string, j: string) =>
	`'# Note ' || ${j} || ' of person ' || ${i} || E'\\n\\nSee [[Note ' || (${j} % ${NOTES_PER_PERSON} + 1) || ']] and #topic-' || (${j} % 7) || E'.\\n\\n' || (select string_agg(substr(md5(${i} || '-' || ${j} || '-' || k), 1, 3 + k % 6), ' ') from generate_series(1, 350) k)`;

/**
 * One transaction that writes the data. Every fifth note sits in the folder "Shared", which
 * each person shares with the next one, who accepted it; notes 10 and 20 of each person are in
 * the recycle bin. Each note has `VERSIONS_PER_NOTE` versions, the last one with the note's text.
 */
export const GENERATE_SQL = `
begin;
insert into "user" (id, name, email, email_verified)
select 'gen-' || i, 'Person ' || i, 'person-' || i || '@example.test', true
from generate_series(1, ${PEOPLE}) i;

insert into folder (owner_id, path)
select 'gen-' || i, 'Shared' from generate_series(1, ${PEOPLE}) i;

insert into note (owner_id, path, content, version, deleted_at)
select 'gen-' || i,
	case when j % 5 = 0 then 'Shared/' else '' end || 'Note ' || j || '.md',
	${noteText('i', 'j')},
	${VERSIONS_PER_NOTE},
	case when j % 10 = 0 then now() - interval '1 day' end
from generate_series(1, ${PEOPLE}) i, generate_series(1, ${NOTES_PER_PERSON}) j;

insert into note_version (note_id, version, kind, path, content, actor_user_id)
select n.id, v, case when v = 1 then 'create'::change_kind else 'update'::change_kind end, n.path,
	n.content || repeat(' Draft.', ${VERSIONS_PER_NOTE} - v), n.owner_id
from note n cross join generate_series(1, ${VERSIONS_PER_NOTE}) v
where n.owner_id like 'gen-%';

insert into share (folder_id, owner_id, grantee_email, grantee_id, access, status, responded_at, mount_name)
select f.id, f.owner_id, 'person-' || (i % ${PEOPLE} + 1) || '@example.test', 'gen-' || (i % ${PEOPLE} + 1),
	'write', 'accepted', now(), 'Shared by Person ' || i
from generate_series(1, ${PEOPLE}) i
join folder f on f.owner_id = 'gen-' || i and f.path = 'Shared';
commit;
`;

/**
 * A count and a hash of each table the data lives in, in a stable order, for the rows whose
 * owner is not one of `without`. It reads only what the app's background job never changes
 * (it fills the plain text and page metadata of notes).
 */
export function checksumSql(without: string[] = []): string {
	const left = without.length
		? `not in (${without.map((id) => `'${id.replace(/'/g, "''")}'`).join(', ')})`
		: `is not null`;
	return `
select * from (
select 'user' as data, count(*), md5(coalesce(string_agg(id || email, ',' order by id), ''))
	from "user" where id ${left}
union all
select 'note', count(*), md5(coalesce(string_agg(id::text || path || content || version || coalesce(deleted_at::text, '') || coalesce(search::text, ''), ',' order by id), ''))
	from note where owner_id ${left}
union all
select 'note_version', count(*), md5(coalesce(string_agg(v.id::text || v.version || v.kind || v.content, ',' order by v.id), ''))
	from note_version v join note n on n.id = v.note_id where n.owner_id ${left}
union all
select 'folder', count(*), md5(coalesce(string_agg(id::text || path, ',' order by id), ''))
	from folder where owner_id ${left}
union all
select 'share', count(*), md5(coalesce(string_agg(id::text || grantee_email || status || coalesce(mount_name, ''), ',' order by id), ''))
	from share where owner_id ${left} and (grantee_id is null or grantee_id ${left})
) checksums order by data;
`;
}
