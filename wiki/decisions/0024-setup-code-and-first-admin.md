---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0024 A setup code from the log guards the first start, and only the wizard answers

## Context

Between the first start of a [self-hosted](../features/self-hosting.md) install and the creation of its first admin, anyone who reaches the address could otherwise claim the instance. The requirement (PM, third milestone) is that a stranger who reaches the URL in that window cannot become admin. The admin's first sign-in cannot depend on email either: SMTP may not be set yet, or may be wrong.

## Decision

- While setup is pending (a self-hosted install, `PLANS_CONFIG` unset, with no completed setup in the `instance` table), **only the setup wizard answers**. Every page redirects to `/setup`; every other request, the sign-in API, `/mcp` and the OAuth discovery documents included, gets `503 setup_required`. `/healthz` and the magic-link check stay open. The hosted service never runs the wizard.
- On the first start the app creates a random **setup code** (64 bits, `xxxx-xxxx-xxxx-xxxx`), stores it in the `instance` row and prints it at every start until setup is done, with a link that fills it in. Whoever can read the server log is the person who runs the server. The code is kept in an HTTP-only, `SameSite=Lax` cookie scoped to `/setup` (Strict would be dropped on the redirect after a link from another site or address), compared in constant time, and deleted when setup ends.
- No account can be created during setup except the one the wizard is signing in (a Better Auth `user.create.before` hook). The wizard asks Better Auth for a magic link for that address and opens it at once instead of emailing it: the setup code already proved who is at the keyboard.
- The link lands on `/setup/done`, which makes that account the **instance admin** (`instance.admin_user_id`) and completes setup. The admin alone sees the instance settings page.
- The setup forms are checked against the address the browser used (the `Host` header) instead of `ORIGIN`, because the wizard may be opened at another address before the public address is saved.

## Consequences

- A stranger who reaches the URL first sees only a page that asks for a code they cannot read, and cannot sign up, sign in or call the connector.
- The person who installs needs the log once: `docker compose logs app`, or `kubectl logs` on Kubernetes.
- The admin's sign-in goes through the normal Better Auth path, so the sign-up hooks (milestones, email preferences, the welcome email) run as for anyone.
- An existing self-hosted install that predates the wizard runs it on upgrade; the owner signs in as the admin with an existing account.

## Alternatives considered

- **The first account to sign up becomes admin.** Simple, but whoever reaches the URL first wins. Rejected.
- **An admin email or password in the environment.** Works for declarative installs, but needs working email (or a password, which the product does not have) and does not fit the one-command install. Left open as a later addition for Kubernetes.
- **Listening only on localhost until setup is done.** Safe, but the wizard could not be completed from another machine, which is the usual case for a home server. Rejected.
