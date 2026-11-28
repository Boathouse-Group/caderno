---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0028 The team audit log and "revoke all connections"

## Context

The team plan needs an audit log (what happened, who, when) that admins export, and a way for an admin to take the team space away from all of a person's connections while their personal access stays ([decision 0026](0026-team-space-and-administration.md)). Note versions already record who changed what, but they disappear with "delete for good" and lose the author when an account is deleted.

## Decision

- **Its own table.** `team_event` holds one row per event: time, kind, actor id, the actor's "name <email>" copied at the time, the connection name an assistant used, the subject (an email, or a path inside the team space) and small details. Rows go when the team goes, and only then.
- **Note changes are recorded in the write itself.** `recordVersion` in the notes service, which every create, edit, move, delete and restore passes through, adds the event inside the same transaction when the notebook is a team space. Skills are told apart by their `Skills/` folder. Nothing else in the notes service knows about teams.
- **Membership, roles, invitations, revocations, checkouts and exports** are recorded by the teams module in the same transaction as the change, except exports, which are recorded once the file is built.
- **The CSV** is RFC 4180, oldest first, with time in UTC; a field that starts like a spreadsheet formula gets a leading apostrophe.
- **Revoke all connections** stores a moment on the membership (`connections_revoked_at`). A connection or token created up to that moment gets the team folder in its scope's `hiddenFolderIds`, so the mount disappears for it, and its folder choices drop the team folder. The person's own notebook and other shares stay in scope.

## Consequences

- The log survives deleting notes for good and deleting accounts.
- A revoked connection loses the team space on its next request, because the scope is resolved on every request.
- Connections the person makes after the revocation see the team space again; whether that should stay so is an open product question on [teams](../features/teams.md).

## Alternatives considered

- **Reading the log from note versions**: no extra writes, but history purges and account deletions would erase it.
- **A database trigger on `note_version`**: catches every write, but hides logic in SQL that the code and the wiki would not show.
- **Revoking the person's connections outright**: decision 0026 rules it out.

## Related

- [Teams](../features/teams.md)
- [Versions and activity](../features/versions-and-activity.md)
- [Connections and OAuth](../features/connections-and-oauth.md)
