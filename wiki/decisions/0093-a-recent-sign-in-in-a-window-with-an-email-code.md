---
date: 2026-11-28
origin: product (owner review of the Admin tab on dev, 2026-11-28)
status: accepted
---

# 0093 A recent sign-in in a window, with a passkey or an email code

Supersedes [decision 0043](0043-instance-settings-need-a-recent-sign-in.md), whose 10 minutes stay and whose card with a sign-in link goes.

## Context

Decision 0043 asked for a sign-in from the last 10 minutes before the instance settings were saved, through a card that sent a sign-in link back to the page or used a passkey. The Admin tab extends the rule to every action, and the owner found the card and its link clumsy: the link opens another tab, and what was typed is lost.

## Decision

- **Every action of the Admin tab needs a session created in the last 10 minutes** (`FRESH_SIGN_IN_MINUTES`), the email server and provider settings included. One line under the tab's intro says so.
- **When an action starts with an older sign-in, a window opens on the page**, before the action's own question if it has one. With a passkey on the account it offers the passkey first and "Send me a code by email instead"; without one, the code. The code is the sign-in page's: Better Auth's email OTP, made by `createSignInCode`, checked with `auth.api.signInEmailOTP`, 6 digits, 10 minutes, once, 3 tries, the sign-in page's limits per address and per client, and its single answer for a wrong, used or expired code ([decision 0085](0085-sign-in-by-a-code-in-the-email.md)). Its email has the code and no link or button.
- **A right code or passkey is a new session** whose cookie comes with the answer; the window closes and the action posts with what was typed or chosen. When the server still finds the sign-in old, the window opens again and the same form posts again.
- **Without JavaScript**, the refused action shows the code's steps on the page; after the code the admin posts the action again.

## Consequences

- No magic link and no new tab in this flow; the instance settings' link-only sign-in email is no longer sent by the app.
- An admin who keeps the tab open types a code (or uses a passkey) once every 10 minutes of changes.

## Alternatives considered

- **Keeping the card and the link.** The owner's review: another tab, and the action to start again.
- **A password or a second factor of our own.** Accounts have no passwords; passkeys and the code already prove the person.
