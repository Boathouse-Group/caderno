---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0037 Passkeys are added by signed-in people and never create accounts

Partly superseded on 2026-11-30 by [decision 0121](0121-passkeys-in-the-email-fields-autofill.md): the email field also offers passkeys in its autofill, next to the button. Everything else stands.

## Context

[Sign-in](../features/sign-in.md) listed passkeys as a v1 method. A passkey proves only that the device holds a key; it says nothing about an email address, and the sign-up rules ([decision 0025](0025-self-hosted-signups-by-invitation.md)) and every lifecycle email depend on one.

## Decision

- **Better Auth's official passkey plugin** (`@better-auth/passkey`, the same version line as Better Auth), with the relying party taken from `ORIGIN` (its host is the RP ID) and the brand as its name. One new table, `passkey` (migration `0011`).
- **Passkeys never create accounts.** Registration needs a session (the plugin's default), so a passkey is always added to an account that exists, from the settings page **Sign-in** (`/settings/sign-in`): the person names it, sees the list with the date each was added, and removes any.
- **Sign-in with a passkey** is a button on `/login`, with discoverable credentials, so no email is typed. After it the page loads again and continues as after a magic link, to the notes or to an assistant's authorization.
- The email link always keeps working; removing the last passkey locks nobody out.
- **Tested with Chrome's virtual WebAuthn authenticator** (`WebAuthn.addVirtualAuthenticator` over the DevTools protocol) in `tests/e2e/passkeys.e2e.ts`.

## Consequences

- A person who signs in often on the same device does it with the fingerprint or screen lock, without waiting for an email.
- Changing the public address (its host) makes existing passkeys unusable, because they are bound to the RP ID. People sign in with the email link and add new ones.
- A passkey cannot be used as a way into a self-hosted instance that is invite-only: there is no account for it to create.

## Alternatives considered

- **Passkey sign-up (an account from a passkey and a typed email).** Would need the email proved anyway, which is the magic link. Rejected.
- **Conditional UI (passkeys offered in the email field's autofill).** Nicer, but browser support still varies; the explicit button works everywhere. Left for later.
