---
date: 2026-11-28
origin: product (owner plan for the Admin tab, 2026-11-28)
status: accepted
---

# 0090 A suspended account still signs in, and can only export

## Context

An admin needs to stop an account that breaks the terms without deleting anything, and the person must keep a way to take their notes away.

## Decision

- **A suspension is a row** in `user_suspension` (who, by whom, when). Nothing else changes; removing the row (reactivating) restores everything.
- **The person can still sign in.** Every page then leads to `/suspended`, which says the account is suspended, offers the export of the whole notebook and "Sign out", and names `SUPPORT_EMAIL` when it is set.
- **One central check refuses everything else** (`isSuspended` and `suspendedAnswer` in `src/lib/server/admin/suspension.ts`): the request hook answers every other request of a suspended session, before any route or Better Auth's handler runs, with 303 to the notice for pages and 403 for everything else (site actions and form posts, the import, sharing, Better Auth's routes other than reading and ending the session and signing in). What still passes: the notice, `/export/notebook.zip`, `/export/note/…`, `/logout`, `/locale`, the legal pages, the icons and `/healthz`.
- **The connector refuses the account's connections and API tokens with 403** (JSON-RPC error `-32003`), reads too, at the MCP endpoint after the token is resolved.
- **An admin cannot be suspended.**

## Consequences

- A suspension takes effect on the next request; nothing needs ending first.
- Other people working in a suspended person's shared folders are not stopped.

## Alternatives considered

- **Better Auth's admin plugin ban.** It refuses the sign-in, so the person could not export.
- **Ending the sessions on suspension.** Not needed: the check holds for every session, and the person keeps the export.
