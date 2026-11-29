---
date: 2026-11-28
origin: product (owner plan for the Admin tab, 2026-11-28)
status: accepted
---

# 0089 The Admin tab shows counts, never content, and logs every action

Partly superseded on 2026-11-29 by [decision 0104](0104-a-person-deletes-their-own-account-in-the-settings.md): a deletion clears the account's id from the admin log's rows about it, and the log also holds rows written by the account's owner and by the deletion script. The rest stands as decided here.

## Context

Running the hosted service needs a way to find an account, change its plan, stop abuse, end sessions and connections, and answer deletion requests without a terminal. Notes are private: whoever runs the service must not read them through its own tools.

## Decision

- **One tab, `/settings/admin`**, for every admin, on the hosted service and on a self-hosted install. It replaces the Instance tab; `/settings/instance` redirects to it.
- **The base rule: an admin never sees people's content.** No note text, note titles, paths, folder names or tree names anywhere in the tab: an account shows its email, join date, status, plan and counts (notes, storage, connections, sessions). A test seeds a known title and folder name and checks that the tab's HTML (card, status and log) holds neither.
- **The account actions**: the plan by hand with an optional end date, suspend and reactivate, end all sessions, revoke all connections and API tokens, and delete on request. Deleting asks twice (the email typed, then a confirmation) and runs the operator script's code (`deleteAccount` in `scripts/account-deletion.ts`, [decision 0081](0081-account-deletion-by-an-operator-script.md)) with its refusals shown as errors.
- **Sessions end by deleting their rows** in our transaction: Better Auth keeps sessions only in the database here (no cookie cache, no secondary storage), so the next request of that browser has none. Its own `deleteUserSessions` would run outside the transaction of the log row.
- **Every action writes one row of `admin_action`** (actor, action, target account id, safe details, time) in the action's own transaction. The target id has no reference, so the row outlives a deleted account; the details hold counts, plan ids, dates and switches, never content or addresses of the allow list. Saving the self-hosted settings, which live in a file, writes its row right after the save.
- **The deletion script refuses an admin** of the installation (the `admin` table) instead of the wizard's account only, and counts the log rows about the account as kept.

## Consequences

- An operator answers a deletion request from the tab or with the script; both run the same code.
- The log shows "a deleted account" for rows whose account is gone.

## Alternatives considered

- **Showing note titles to help with abuse reports.** Against the base rule; counts are enough to see abuse of the limits.
- **Better Auth's revocation API.** It cannot share the log row's transaction.
