---
date: 2026-11-30
origin: product owner (issue #1, 2026-11-30), details by engineering
status: accepted
---

# 0120 "End other sessions" in the Sign-in tab, and the session routes need a recent sign-in

Answers [#1](https://github.com/Boathouse-Group/caderno/issues/1). Supersedes in part [decision 0101](0101-consent-and-a-new-client-secret-need-a-recent-sign-in.md): the passkey email P1 now names "End other sessions" and the Assistants and tokens tab after the removal of the passkey. Everything else in it stands.

## Context

The passkey email P1 tells a person who did not add a passkey to remove it in the Sign-in tab. Removing it stops new sign-ins with it, but the session that added it stays open, and a person had no way to end it from the settings. Better Auth has `revokeOtherSessions`, which ends every session of the account but the one of the request. Its HTTP routes for sessions (`/revoke-other-sessions`, `/revoke-sessions`, `/revoke-session`) accepted any signed-in session.

## Decision

- **The Sign-in tab has a "Sessions" card** with "End other sessions": "End every other session of your account, on every browser and device. This one stays open." It ends every other session of the account that has not expired; the current one stays. It is its own action, separate from removing a passkey.
- **It needs a recent sign-in** (`isFreshSignIn`, 10 minutes, the same window and code steps as adding a passkey, [decision 0093](0093-a-recent-sign-in-in-a-window-with-an-email-code.md)). The card says "To end other sessions, you need to have signed in within the last {minutes} minutes." The `endOtherSessions` action refuses an older session with 403 and `reauth` before it ends anything. With scripts the window comes first when the page knows the sign-in is old, then the question "End every other session?" ("Every other browser signed in to your account is signed out. Assistants and tokens keep their access.", with "Cancel" and "End other sessions"), and the window again when the server finds it old. Without scripts the code steps show in the card, and after "Confirmed. Make the change again." the person chooses the button again. The code makes a new session, so the session from before the code is one of the others.
- **The action calls Better Auth's `revokeOtherSessions`** with the request's headers (`endOtherSessions` in `src/lib/server/sign-in/sessions.ts`) and answers how many sessions ended: "Done. Sessions ended: {count}." or "There were no other sessions." The count is the other sessions that had not expired before the call and are gone after it.
- **An ended session is refused at its next request.** Better Auth keeps sessions only in the database here (no `session.cookieCache`, no `secondaryStorage`), and the request hook reads the session from it on every request, so the ended browser is signed out on the site, on Better Auth's routes and on anything that needs a session, such as an authorization in progress at `/connect`.
- **Assistants and tokens keep their access.** OAuth tokens point at the session that made them with `ON DELETE SET NULL`, and API tokens have no session; the P1 email sends the person to the Assistants and tokens tab for those.
- **The session routes need a recent sign-in.** `/revoke-other-sessions`, `/revoke-sessions` and `/revoke-session` are in `RECENT_SIGN_IN_PATHS`, so Better Auth's `hooks.before` refuses them to a session older than 10 minutes with 403 and `RECENT_SIGN_IN_REQUIRED`. The hook runs for `auth.api` calls too (only `disabledPaths` is limited to HTTP), so the server call of the action passes it with the same recent session the action checked.
- **P1 gives the order**: remove the passkey, then "End other sessions" in the same tab, then look in the Assistants and tokens tab, then check the email account ([emails](../features/emails.md)).

## Consequences

- A person who did not add a passkey can end the session that added it, after one code or one passkey when their own sign-in is older than 10 minutes.
- Signing out stays `/sign-out`, which needs nothing; only ending other sessions needs a recent sign-in.
- Proved by `src/routes/settings/sign-in/sessions.spec.ts` (every other session ends and this one stays, the count, an expired session not counted, an old session refused with nothing ended, an ended session refused through `getSession`, `/get-session` and a route that needs a session, the three routes refused over HTTP and the server call refused to an old session), `src/lib/server/instance/fresh-sign-in.spec.ts`, `src/lib/server/sign-in/passkey-email.spec.ts` (the P1 text in both languages) and `tests/e2e/end-other-sessions.e2e.ts` (with and without JavaScript).

## Alternatives considered

- **Ending the other sessions when a passkey is removed.** The person may remove a passkey of their own for other reasons, and would lose their other browsers without asking. Kept as two actions, in the order P1 gives.
- **Deleting the rows ourselves**, as the Admin tab's "End all sessions" does. Better Auth's route already ends every other session and keeps the current one by its token, so the action uses it and only counts.
- **Closing the three HTTP routes** (`disabledPaths`). The page posts to its own action, so nothing in the app needs them, but closing them would also close them to a person's own client; behind the recent sign-in they keep working and give nothing to an old session.
