---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0027 The team space belongs to an account of its own

## Context

[Decision 0026](0026-team-space-and-administration.md) makes the team space a mounted folder whose notes belong to the team and stay when people leave. Every note, folder and version in the schema has a user as its owner, and the sharing machinery ([decision 0021](0021-shared-folders-as-mounts.md)) mounts a folder of one owner in another person's workspace. The team needs an owner that never leaves.

## Decision

- Each team has an account of its own (`team.owner_user_id`) that owns one folder, the team space. Its id starts with `team_` and its address is under the reserved domain `team.invalid`, so no email can reach it.
- Nobody signs in as that account: no sign-in link is sent to it and no account can be created with such an address. Lifecycle emails skip it.
- Members get the space as a mount of kind `team` in `listMounts`, next to the folder shares. The workspace, the connector, search and skills work there through the same code as for shares. The mount is writable while the team is live and read-only after a trial that ended.
- Team skills are accepted for every member by construction, and the workspace refuses writes to `Skills/` folders of the team space unless the person is an admin.
- The team's billing details are stored against that account in `billing_profile`.

## Consequences

- No owner column changes: notes, versions, the recycle bin, limits and export work for the team space as for any notebook. Notes there count for the team, never for a member.
- Removing a member deletes only their membership: their notes in the space keep the team as owner.
- Anything that lists accounts must leave team accounts out; today nothing lists accounts besides the sign-in checks, which refuse them.

## Alternatives considered

- **A team id on notes and folders**, with the owner nullable: the cleanest model, but every query, index and check in the notes service would change.
- **The creator owns the space and shares it**: the notes would leave with the creator, against decision 0026.
- **Copying notes into each member's notebook**: breaks the single owner and every edit would need syncing.

## Related

- [Teams](../features/teams.md)
- [Folder sharing](../features/folder-sharing.md)
