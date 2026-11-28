---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0025 Self-hosted sign-ups are by invitation unless the admin opens them

## Context

[Self-hosting](../features/self-hosting.md) and [sign-in](../features/sign-in.md) left open how a self-hosted instance restricts who may sign up. Magic-link sign-in creates the account on first use, so on an instance reachable from the internet anyone who finds the address would get an account and the full product, with no limits.

## Decision

- A setting, `SIGNUPS`, chosen in the setup wizard and on the instance settings page: `invite-only` or `open`. Unset, it is **invite-only on a self-hosted install** and open on the hosted service.
- With invite-only, a new account can be created only for an address that a member already shared a folder with (a pending [share](../features/folder-sharing.md)), or that matches the admin's allow list (`SIGNUP_ALLOW`: emails and `@domain` entries). Existing accounts sign in as usual.
- The check runs in Better Auth's `user.create.before` hook, so no path creates an account around it. The magic-link sender also skips the email for an address that may not sign up, and the sign-in page looks the same either way, so it reveals nobody's account. The sign-in page says that accounts are by invitation.

## Consequences

- A personal or family instance can sit on the internet without strangers joining, and members invite people the way they already work together, by sharing a folder.
- A stranger who asks for a link gets the usual "check your email" page and no email. Someone invited under another address than the one they type gets no feedback; the hint on the sign-in page points them to the admin.
- The hosted service keeps open sign-ups.

## Alternatives considered

- **Open by default.** Matches the hosted service, but puts every self-hosted instance one link away from strangers. Rejected.
- **Closed, with only the admin adding people.** Safe, but every new person would need an admin action even when a member wants to share a folder with them. Rejected; the allow list covers the admin's case.
- **An error message for addresses that may not sign up.** Clearer for a mistyped address, but it tells anyone which addresses have an account. Rejected.
