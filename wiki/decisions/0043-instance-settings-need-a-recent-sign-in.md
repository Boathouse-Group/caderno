---
date: 2026-11-26
origin: engineering (end-to-end security review 2026-11-26)
status: superseded
---

# 0043 Changing the instance settings needs a recent sign-in

Superseded on 2026-11-28 by [decision 0093](0093-a-recent-sign-in-in-a-window-with-an-email-code.md): the 10 minutes hold for every action of the Admin tab, asked in a window with a passkey or an email code instead of the card and its link.

## Context

The instance admin of a self-hosted install sets the public address, the outgoing email server and the sign-in provider on `/settings/instance`. Whoever controls the email server or the provider can sign in as any account, so a session left open on a shared computer, or stolen, was enough to take every account.

## Decision

- **Saving the instance settings needs a sign-in from the last 10 minutes** (`FRESH_SIGN_IN_MINUTES`, `src/lib/server/instance/fresh-sign-in.ts`), measured from the creation of the session. Otherwise nothing is saved and the form says to sign in again.
- **The page offers the way back**: a card "Confirm it is you" sends a sign-in link to the admin's address that returns to the page, or signs in with a passkey; either makes a new session.
- **The setup wizard is unchanged**: its admin has just signed in.
- **The self-hosting page states the trust level**: the instance admin can read every note through the email and sign-in settings and the server itself, and is trusted like whoever runs the server.

## Consequences

- An admin who comes back to an open tab after a while signs in once more before saving.
- The test email stays available without a recent sign-in: it never reuses the saved password with another server.

## Alternatives considered

- **Asking for the password.** Accounts have no passwords (magic links, a provider, passkeys).
- **Re-authenticating for every change on the site.** The risk is in these settings only.
