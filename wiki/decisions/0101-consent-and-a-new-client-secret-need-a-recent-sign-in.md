---
date: 2026-11-29
origin: product (owner's criteria for the consent and rotation batch, 2026-11-29)
status: accepted
---

# 0101 Consent and a new client secret need a recent sign-in, and a new passkey sends an email

Supersedes in part [decision 0098](0098-new-access-needs-a-recent-sign-in.md), whose rule for passkeys, API tokens and new manual clients stays, and whose "rotating a client's secret needs nothing" goes.

Partly superseded on 2026-11-30 by [decision 0120](0120-end-other-sessions-in-the-sign-in-tab.md): the Sign-in tab has "End other sessions", and the P1 email names it and the Assistants and tokens tab after the removal of the passkey.

## Context

[Decision 0098](0098-new-access-needs-a-recent-sign-in.md) asked for a sign-in from the last 10 minutes before a new passkey, API token or manual OAuth client, and left two ways in open: "Allow" on the connect page, which gives an assistant a token, and a new secret for a manual client, which lets whoever holds it sign in through the client. A stolen session could do either. A person also had no way to hear that a passkey was added to their account.

## Decision

- **"Allow" at `/connect` needs a recent sign-in** (`isFreshSignIn`, 10 minutes). The `allow` action refuses an older session with 403 and the form's message `reauth` before it makes anything: no pending connection, no consent, no code. Better Auth's `hooks.before` also refuses a yes at `/oauth2/consent` (`accept: true`) to an older session with `RECENT_SIGN_IN_REQUIRED` (`needsRecentSignIn` in `src/lib/server/instance/fresh-sign-in.ts`), so the rule holds for any caller of the route.
- **"Cancel" never needs it**: a no at the consent route gives nothing.
- **The page opens the recent sign-in's window** ([decision 0093](0093-a-recent-sign-in-in-a-window-with-an-email-code.md)) before the post when it knows the sign-in is old, and after it when the server finds it old; after the passkey or the code the same form posts again with the name, access and folders that were chosen, and the flow ends with the redirect to the client as before. The window says "To give an assistant access, you need to have signed in within the last 10 minutes." (the minutes from `FRESH_SIGN_IN_MINUTES`) and the code's email says to type it on the page where the assistant is being connected. The recent sign-in's two steps are actions of the connect page and keep its signed query in the address; the new session made by the code or the passkey is the one the authorization continues with.
- **A sign-in made during the authorization is recent**, so the common case (the sign-in page resumes the authorization) never sees the window.
- **Without JavaScript**, a refused "Allow" shows the code's steps above the form. Each step posts the form's name, access and folders along (hidden inputs), the action checks them with `connectSchema` and returns them in the form, so after "Confirmed. Choose "Allow" again." the form shows exactly what was chosen and "Allow" is enough. Values that do not validate come back as the narrowest choice, read only with no folder selected, never as the page's defaults (`carriedChoices`, `src/lib/server/connect-choices.ts`).
- **Nothing replays**: the refusal keeps nothing on the server, every post of "Allow" is checked again, the code works once, and the signed query keeps Better Auth's 10-minute expiry.
- **An expired request restarts the authorization.** The expiry now also covers the code's round trip. When the signed query has expired at "Allow", or when the page loads after the code steps, and its signature is still ours (checked as Better Auth checks it, less the time), the action or the load redirects to `/api/auth/oauth2/authorize` built from the signed query's own `client_id`, `redirect_uri`, `response_type`, `scope`, `state`, `code_challenge`, its method and `resource`, and nothing from the form or from other parameters of the address; the authorization checks all of them again, and a person with a session lands on a fresh `/connect`. A query whose signature does not match stays `400 invalid_oauth_request`. "Cancel" after the expiry keeps that 400: restarting would show the question again to someone who answered no.
- **A connection set up on the connect page is for its own client.** Better Auth tells the callback that picks the connection (`consentReferenceId`) the session and the scopes but not the client, so `hooks.before` refuses a `/oauth2/continue` after the connect page and a yes at `/oauth2/consent` with 400 when the session's newest pending connection belongs to another client than the request's `client_id`.
- **`/oauth2/update-consent` is closed** (`disabledPaths`, 404): nothing in the app edits a consent, which the connect page makes and the assistant's tokens carry.
- **A new secret for a manual client needs a recent sign-in**: `rotateClient` refuses an older session with 403 and keeps the old secret. On the page the window comes first, then the question "New secret for …?", and the window again when the server finds the sign-in old; without JavaScript the card shows the code's steps. Deleting a client still needs nothing.
- **A new passkey sends a service email (P1)** to the account's address, after Better Auth stored it: the `hooks.after` of `/passkey/verify-registration` hands the stored passkey to `notifyPasskeyAdded` (`src/lib/server/sign-in/passkey-email.ts`), which sends it in the background through `sendFlowEmail`, once per passkey (key `P1:<passkey id>`), in the person's language. It names the passkey (or "Passkey without a name"; control characters and line or paragraph separators in the name become spaces and the name is cut to 60 characters, and the `hooks.before` of the route refuses a longer name or one with control characters with 400), the date and time in Lisbon time, and, if it was not them, says to remove it in the Sign-in tab and to check that nobody else has access to their email; its one button opens that tab. It has no link or code that signs anyone in, and it goes whatever the marketing consent says. A failed send is logged, recorded in `email_failure` with the kind `P1`, and leaves the passkey as it is.

## Consequences

- An assistant connected with an older session costs one code or one passkey on the connect page; a person who signs in to connect it sees nothing new.
- `needsRecentSignIn` is the one list of Better Auth routes the hook guards; a new route that adds a way in is added there.
- There is no "sign out other sessions" for a person yet, so the passkey email names the removal and a check of the email account, and no other step.
- Proved by `src/lib/server/instance/fresh-sign-in.spec.ts`, `src/routes/connect/recent-sign-in.spec.ts`, `src/routes/settings/connections/recent-sign-in.spec.ts`, `src/lib/server/sign-in/passkey-email.spec.ts`, `src/lib/server/sign-in/passkey-email-failure.spec.ts`, `src/lib/server/passkey-registration.spec.ts`, `src/lib/server/oauth-flow.spec.ts`, `src/lib/server/oauth-consent.spec.ts` and `tests/e2e/recent-sign-in-connect.e2e.ts` (the whole connection of an assistant after an old sign-in, after a sign-in during the authorization, when the sign-in turns old on the page and without JavaScript, where the choices come through the code steps and the connection is read only on the one folder; a new secret after an old sign-in; the passkey email with a virtual authenticator).

## Alternatives considered

- **Asking on the sign-in page instead** (a `prompt=login` or `max_age` of our own). It would send everyone back to the sign-in page, also the person who just signed in, and lose what was chosen on the connect page.
- **A check only in the `allow` action.** Better Auth's consent route is reachable over HTTP; the hook makes the rule hold there too.
- **The passkey email from the settings page.** Registration posts straight to Better Auth's route from the browser, so only the route's hook sees every new passkey.
