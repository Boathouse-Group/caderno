---
date: 2026-11-26
origin: PM, to be reviewed by the owner (third-milestone brief)
status: accepted
---

# 0026 The team space, its administration and its trial

Redacted on 2026-11-28, before the repository became public: the trial's length and seats were removed from this page, since they are commercial terms and now live only in the private deployment configuration ([decision 0079](0079-team-numbers-in-configuration.md)).

## Context

The third milestone adds the team plan ([teams](../features/teams.md)): admins and members, notes that stay when someone leaves, a team skill for everyone, central administration and a trial. Engineering proposed five rules for the parts the brief left open, and the PM approved all five.

## Decision

1. **The team space is a mounted folder.** Each member sees the team's space as a folder mounted in their notebook, the same way shared folders appear ([decision 0021](0021-shared-folders-as-mounts.md)). Its notes belong to the team. Personal notebooks stay private and admins never see them.
2. **"Revoke all connections" is about the team.** When an admin revokes all of a person's connections, the team space is removed from every connection of that person. Their personal access through those connections stays.
3. **Members' personal notebooks.** While someone is a member, their personal notebook has the personal plan's limits. When they leave it returns to the free plan and nothing is deleted. Above the free limit the usual rule applies: reading, editing and exporting continue, and only new notes are refused ([plans and limits](../features/plans-and-limits.md)).
4. **Only admins edit team skills.** Team skills are active for every member's assistant without acceptance, so only admins may create, change or delete them.
5. **The trial.** A fixed number of seats, once per account. When it ends without payment, the team space becomes read-only with export, and members' personal notebooks return to the free limits.

## Consequences

- The sharing machinery (mounts, scopes, skill fingerprints) carries the team space, so the connector, the reader and search work there without a separate path.
- Admin power stops at the team boundary: an admin can cut a person's access to the team, never reach their personal notes or connections.
- A member's own notes inside the team space belong to the team and stay when they leave.

## Alternatives considered

- **A separate team notebook** with its own connector address: cleaner separation, but every member would need a second connection, and assistants could not combine personal and team notes in one session.
- **Revoking the person's connections entirely**: safer for a lost laptop, but it reaches into personal use the team does not own.
- **Members editing team skills**: friendlier, but any member could plant instructions in every colleague's assistant.
