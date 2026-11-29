---
date: 2026-11-29
origin: engineering (review of the Admin tab, connection edit and PostHog batch, 2026-11-29)
status: accepted
---

# 0098 New access needs a recent sign-in

Partly superseded on 2026-11-29 by [decision 0101](0101-consent-and-a-new-client-secret-need-a-recent-sign-in.md): "Allow" at `/connect` and a new secret for a manual client now need a recent sign-in too, and a new passkey sends the account an email. The rule for passkeys, API tokens and new manual clients stands as decided here.

## Context

A connection edit that adds access already needs a sign-in from the last 10 minutes ([decision 0095](0095-editing-a-connection-in-place.md), [decision 0093](0093-a-recent-sign-in-in-a-window-with-an-email-code.md)). Three other ways to add access did not. Better Auth's passkey registration routes check only its own `freshAge`, which is a day by default, so a stolen session could register its own passkey, sign in with it and hold a "recent" session. A new API token and a new manual OAuth client ([decision 0056](0056-manual-oauth-clients-per-person.md)) are access for another program, and a stolen session could make either.

## Decision

- **Both passkey registration routes** (`/passkey/generate-register-options` and `/passkey/verify-registration`) answer 403 with the code `RECENT_SIGN_IN_REQUIRED` unless the session is a recent sign-in (`isFreshSignIn`, 10 minutes). The check is in Better Auth's `hooks.before` in `src/lib/server/auth.ts`, so it holds for any caller of the routes; `freshAge` is not changed, so nothing else of Better Auth's changes.
- **Creating an API token and creating a manual OAuth client** (the `createToken` and `createClient` actions of `/settings/connections`) refuse with the same rule and make nothing.
- **The pages open the recent sign-in's window** ([decision 0093](0093-a-recent-sign-in-in-a-window-with-an-email-code.md)) before the action when the sign-in is not recent, then continue with what was typed: adding a passkey on `/settings/sign-in`, and the two creation forms. When the server finds the sign-in old after all (the page was open past the 10 minutes), the window opens and the same action runs again. On `/settings/connections`, without JavaScript the card shows the code's steps. A passkey needs JavaScript anyway.
- The code's email names the tab it is typed in: the Sign-in tab here, the Assistants and tokens tab for the two creation forms.
- Removing access, revoking, rotating a client's secret and deleting a client need nothing.

## Consequences

- A person with an old session who signs in again with a passkey or a code can then add what they came to add.
- `RECENT_SIGN_IN_PATHS` (`src/lib/server/instance/fresh-sign-in.ts`) lists the routes the hook guards; a new Better Auth route that adds a way in is added there.
- Two other ways to add or open access are not gated by the recent sign-in yet: consent at `/connect` (`auth.api.oauth2Consent` in `src/routes/connect/+page.server.ts`) and the rotation of a manual client's secret (`rotateClient` in `src/routes/settings/connections/+page.server.ts`). A later batch gives them the same modal, with a test of the Claude connection flow.
- Proved by `src/lib/server/passkey-registration.spec.ts`, `src/routes/settings/connections/recent-sign-in.spec.ts` and `tests/e2e/recent-sign-in-new-access.e2e.ts` (a virtual authenticator for the passkey path).

## Alternatives considered

- **Setting Better Auth's `freshAge` to 10 minutes.** It applies to every route that uses the middleware (account deletion, session management), which this decision does not touch.
- **A check only on the page.** The routes are reachable without it.
