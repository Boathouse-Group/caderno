---
date: 2026-11-28
origin: product (owner plan for the Admin tab, 2026-11-28)
status: accepted
---

# 0088 Admins in a table, and an admin named by the configuration

## Context

A self-hosted install had one admin, the account the setup wizard created (`instance.admin_user_id`, [decision 0024](0024-setup-code-and-first-admin.md)), and the hosted service had none, since it never runs the wizard. The Admin tab needs admins on both, more than one, and a way to name the first one without the wizard.

## Decision

- **Admins live in a table**, `admin`: the account, how it became one (`configuration`, `setup` or `admin`), who added it and when. Migration `0016` copies the wizard's admin into it, and the wizard adds its account there from then on.
- **`ADMIN_EMAIL`** (optional) names an account that is always an admin. It becomes one when the app starts and whenever that account signs in (Better Auth's `session.create.after` hook), so an account created after the start counts at its first sign-in. The tab cannot remove it while the variable names it; taking it out of the variable leaves the admin in place, and the tab can then remove it.
- **The last admin cannot be removed.** Every change to the admins takes one transaction-scoped PostgreSQL advisory lock and counts under it, so two removals at once cannot both pass.
- **Admins are added by the email of an existing account** in the tab, and every admin gets an email when one is added or removed, the removed one too. The setup wizard's first admin sends none.
- **An admin is never suspended and never deleted** in the tab or by the deletion script: remove the admin first.
- **Better Auth's admin plugin is not used.** Its ban stops a person from signing in, while a suspension here keeps the sign-in and the export ([decision 0090](0090-a-suspended-account-signs-in-and-only-exports.md)); its role is one field on the user without who added it or when; and it adds HTTP routes for every admin operation that would have to be closed.

## Consequences

- `isAdmin` in `src/lib/server/admin/admins.ts` replaces `isInstanceAdmin`, for the tab and for `TEAM_CREATION=admin` on a self-hosted install.
- `instance.admin_user_id` stays, as the record of the wizard's account; the admin table is what counts.
- The idea "an admin declared in the environment" of the self-hosting page's open questions is built.

## Alternatives considered

- **A role column on the user.** It cannot say who added an admin or when without a second table anyway.
- **Making the configured admin an admin only while the variable names it**, without a row. The list, the log and the last-admin rule would need two sources.
- **Adding the configured admin only at start.** An account created later would wait for a restart.
