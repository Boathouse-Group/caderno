---
date: 2026-11-29
origin: engineering (review of the Admin tab, connection edit and PostHog batch, 2026-11-29)
status: accepted
---

# 0099 Only the configured admin and the first-setup admin change the installation settings

## Context

[Decision 0088](0088-admins-in-a-table-and-the-configured-admin.md) lets any admin add other admins. On a self-hosted install the Admin tab also holds the installation's settings: the email server and the sign-in provider, with the name, the public address and who may create teams in the same form. The email server and the provider decide who receives sign-in links and which identities sign in, so whoever changes them can sign in as anyone. An admin added in the tab by another admin should not get that reach.

## Decision

- **Only two admins may change those settings**: the account `ADMIN_EMAIL` names, and the account the setup wizard made the first admin (`instance.admin_user_id`). Both are admins of the installation. `mayChangeInstanceSettings` in `src/lib/server/admin/admins.ts` decides; `ADMIN_EMAIL` matches an account only when the account's stored email is ASCII and, in lower case, equals the configured address in lower case, so no Unicode look-alike (the Kelvin sign lower-cases to `k`) matches; a non-ASCII `ADMIN_EMAIL` stops the start.
- **The section is hidden from the other admins**, not shown read-only: the page's load returns no settings for them, and the `settings` and `testEmail` actions answer 403. A read-only copy would show the SMTP host and user to people who cannot change them, and would leave a form that looks broken. The Admin tab's other sections, the sign-ups included, stay for every admin.
- **The log says what changed.** `instance_settings_saved` records the groups of settings the save changed (`address`, `name`, `signups`, `teams`, `smtp`, `provider`), names only and never values. The row is written right after the file is saved and before the restart is scheduled; a failed insert is logged as an error and does not undo the save.
- On the hosted service nothing changes: there is no settings section there.

## Consequences

- An admin added in the tab never gets the email server or the provider. To give someone that, name them in `ADMIN_EMAIL`.
- If the setup wizard's admin is removed from the admins, they lose the section with the role; `ADMIN_EMAIL` still names an admin that the tab cannot remove while it is set.

## Alternatives considered

- **Read-only for the other admins.** See above.
- **Any admin may change them.** The reach of an admin added in the tab would equal the owner's, which the review found too wide.
