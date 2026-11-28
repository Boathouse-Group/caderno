---
date: 2026-11-26
origin: PM, to be reviewed by the owner (third-milestone review of the team plan)
status: accepted
---

# 0029 Team plan choices, and teams on self-hosted installs

Redacted on 2026-11-28, before the repository became public: the trial's number of seats in choice 8 was removed from this page, since it is a commercial term and now lives only in the private deployment configuration ([decision 0079](0079-team-numbers-in-configuration.md)).

## Context

Building the team plan ([teams](../features/teams.md)) needed ten product choices the brief and [decision 0026](0026-team-space-and-administration.md) did not settle. Engineering took the conservative option for each and the PM reviewed them.

## Decision

Kept as built:

1. **One team per account** in v1. People who work with several clients use shared folders.
2. **Invitations need acceptance**, even from people who already have an account.
3. **Pending invitations take a seat.**
4. **Only admins export the team space** as a zip. Members can still download, one by one, the notes they read.
5. **After "revoke all connections"**, connections the person makes later see the team space again. To shut someone out for good, an admin removes them from the team; the interface says so next to the button.
6. **Deleted team notes** go to the team's recycle bin, which admins see and restore from.
7. **After the trial ends**, admins can still remove members, change roles and revoke connections, and cannot edit team skills.
8. **During the trial** the seats stay at the trial's number; more seats come with the checkout.

Changed by the PM:

9. **Teams exist on self-hosted installs.** It is the main use for companies that install the app themselves, and the product's principle is that everything is in the code. A self-hosted install has no trial, no checkout and no seat limit. Who may create teams follows the instance's configuration.
10. **Admins can rename the team.** Deleting a team stays impossible in v1, and the last admin cannot leave.

## Consequences

- The team code no longer depends on plans being configured; the hosted service adds the trial, the checkout and the seats on top.
- A self-hosted instance needs a setting for who may create teams, editable by the instance admin.
- Renaming a team changes the name of its mount for every member; links between notes inside the team space keep working, because they are relative to the space.

## Alternatives considered

- **Teams only on the hosted service** (as first built): simpler, but leaves out the companies that self-host, against the principle that the code holds the whole product.
- **Several teams per account:** useful for consultants, at the cost of a team switcher and mixed mounts; shared folders cover the case in v1.
