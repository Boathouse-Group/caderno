---
date: 2026-12-13
origin: product (owner decision 2026-12-13)
status: accepted
---

# 0157 Folder changes are recorded

## Context

Each change to a note has a version, with who made it. A change to a folder had no record of its own: a rename or a delete showed only in the versions of the notes in the folder ([decision 0035](0035-notes-and-folders-on-the-site.md)). When the folder was empty there was nothing. An assistant can delete an empty folder since [decision 0153](0153-the-connector-deletes-folders.md), and the person could not find out that it did, or when ([#144](https://github.com/Boathouse-Group/caderno/issues/144)).

## Decision

**What is recorded.** Each create, rename, move and delete of a folder that a person or an assistant asks for, with who did it, the connection, the path, the old path of a rename or a move, and the time. A new path below the same parent is a rename, and one below another parent is a move.

- One record for each operation, also when it makes the folders above or takes the folders below.
- A folder that a note write, a note move or a restore makes has no record. The line of the note has that path.
- The record is written in the transaction of the operation. An operation that fails leaves none.

**Where.**

- **A person's notebook: the table `folder_change`.** The row belongs to the owner of the notebook, also when a person they share the folder with made the change. The tick deletes rows older than the activity view shows (`ACTIVITY_DAYS`, 30 days), as it does for `connection_change` ([decision 0096](0096-connection-activity-kept-30-days.md)).
- **A team space: the audit log.** The kinds are `folder_created`, `folder_renamed`, `folder_moved` and `folder_deleted`, also for a `Skills` folder. The subject is the path inside the space, and the detail `from` is the old path. They stay as long as the log does, they are in its CSV, and `folder_change` has no row for them. An event has the time of the clock when it is recorded, not the time when its transaction started, also the event that a person left when their account is deleted. The folder is recorded after its notes. So the folder comes first on the page, which shows the 50 newest events, and last in the CSV, also when more than 50 notes went with it.

**Who sees them.**

- `/settings/activity` shows the folder changes of a connection in its card, together with its note changes, the 10 newest by date. Only changes in the person's own notebook show, as for notes.
- A new card, "Other changes to folders", shows the 10 newest that none of the person's connections made: the person's own on the site, and those of someone else. It is there only when it has entries, also for a person with no connection.
- The change of someone else shows as "A person you share this folder with", with no name and no connection name ([decision 0046](0046-other-peoples-connections-stay-unnamed.md)). When that person's account is gone, it reads the same. That person does not see it in their own activity.
- The audit log on the page of a team's admins shows the event, the path and the old path.

## Consequences

- A person finds each folder that an assistant deleted, empty or not, with the name of the connection.
- A folder change older than 30 days is gone from a person's activity. The versions of the notes that moved with the folder stay.
- Changes made before this release have no record.
- The migration adds one table and one type. The previous release does not read them, so it can run beside this one and after a rollback; folder changes made by it have no record in `folder_change` or in the audit log.
- The private and protected marks of a folder, and its shares, are not folder changes here and have no record. A folder of a team space can have neither mark, and nobody can share it.
- The privacy policy names the record of folder changes: what it holds, its 30 days, and that the changes a person made in other people's folders stay for that time without their name after their account is deleted. The account deletion page says the last point too.

## Alternatives considered

- **Record only the delete of an empty folder.** It closes the gap that was found. But a create and a rename of an empty folder leave no trace either, and a list with only deletes is hard to read. Rejected.
- **Write to the versions of the notes.** An empty folder has no note, and a version belongs to a note. Rejected.
- **One table for people and teams.** The audit log has its own rules: it copies the name and the email of the person, it names the connection, and it is never deleted after a time. Rejected.
- **Keep the rows for as long as the account exists.** No page shows them after 30 days. Rejected.

## Related

- [Versions and activity](../features/versions-and-activity.md)
- [Teams](../features/teams.md)
- [Notes and folders](../features/notes-and-folders.md)
