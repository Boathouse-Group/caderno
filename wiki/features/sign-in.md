---
status: done
phase: v1
updated: 2026-11-28
---

# Sign-in

## Summary

People sign in without a password: with a magic link sent by email, with Google or another OpenID Connect provider when the instance configures one, or with a passkey they added in the settings.

Progress (2026-11-26): all three methods work end to end, including the return to an assistant authorization. Google is ready by configuration and proved against a test provider; no Google credentials are configured yet.

## Behaviour

- **Magic link (v1).** The person enters an email address and receives a link that signs them in. The same flow creates the account on first use. The email is sent over SMTP ([emails](emails.md)).
- **Sign-in with a provider (built 2026-11-26).** One OpenID Connect provider, Google by default ([decision 0036](../decisions/0036-sign-in-with-an-openid-connect-provider.md)). With `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` set, the sign-in page shows "Continue with Google" (or with `OIDC_NAME`); `OIDC_ISSUER` points at another provider. Off when unset. It also lives in the settings file, so the setup wizard and the instance settings page set it ([self-hosting](self-hosting.md)).
  - The first sign-in creates the account, by the same rules as a magic link: invite-only on a self-hosted install, nobody but the wizard's admin before setup ends, never the address of a team space. The account's flows run as for any sign-up: milestones, email preferences, pending folder shares (which then wait for the person's answer, [decision 0050](../decisions/0050-share-acceptance-as-built.md)), the welcome email A1.
  - A provider sign-up starts without the marketing consent, since the sign-in page's box is not part of that flow. The person gives or withdraws it on `/settings/data`, whose first card is "Emails": one box for tips and news and one for versions and security notices, each with a sentence on what it sends, and "Save my choices". While it is off, a person with a provider account reads there that they signed in with the provider and were not asked ([decision 0049](../decisions/0049-share-acceptance-and-fifth-milestone-answers.md); proved by `tests/e2e/sign-in-provider.e2e.ts`).
  - Every new account needs a verified email: the provider must send `email_verified: true`, or no account is made.
  - A person who already has an account with the same email, from a magic link, gets the provider linked to it only when the provider verified the email (and the account's email is verified, which a magic link makes it). Otherwise the sign-in is refused and the account stays as it was. Later sign-ins find the account by the provider's subject.
  - A refusal comes back to the sign-in page with a reason: accounts by invitation (on the hosted service, that it opens soon), an email the provider did not confirm, or a failure to try again.
- **Passkeys (built 2026-11-26).** Signed in, a person adds a passkey on `/settings/sign-in` ("Sign-in" tab) with a name, sees their passkeys with the date each was added, and removes them. "Sign in with a passkey" on `/login` signs in with no email typed. Passkeys never create accounts ([decision 0037](../decisions/0037-passkeys-added-by-signed-in-people.md)).
- **Review account (built 2026-11-26).** The Claude and ChatGPT directory reviewers test with an account of ours and cannot use magic links (decided by the PM, 2026-11-26). With `REVIEW_ACCOUNT_EMAIL` and `REVIEW_ACCOUNT_PASSWORD` (16 characters or more) set, that one email signs in with a password at `/login/review`, linked from the sign-in page only while it is on; the account is created, or its password reset, at start. Better Auth's password sign-in is on only then, sign-up with a password is off, and a hook refuses every other email. Off by default. Proved by `tests/e2e/review-account.e2e.ts`.
- **Who may sign up (built 2026-11-26).** `SIGNUPS` is `open` or `invite-only`; unset, it is invite-only on a self-hosted install and open on the hosted service ([decision 0025](../decisions/0025-self-hosted-signups-by-invitation.md)). With invite-only, a new account needs a pending folder share or a match in the admin's allow list (`SIGNUP_ALLOW`, emails and `@domain`). Better Auth's `user.create.before` hook enforces it for every method; the magic-link sender skips the email for other new addresses, and the magic-link page looks the same either way. Its line under the sign-in options says that accounts are by invitation on a self-hosted install and that the service opens soon on the hosted one (next bullet), and the "link sent" screen never says whether the address may sign in.
- **The hosted service opens soon (decided 2026-11-27, owner; [decision 0078](../decisions/0078-the-hosted-service-says-it-opens-soon.md)).** Where plans are configured and sign-ups are invite-only, the sign-in page says that the service opens soon instead of "by invitation, ask the admin": under the sign-in options ("{app} opens soon. For now, only people who already have an account, or who were invited by someone already using {app}, can sign in."), when the provider is refused ("{app} opens soon, and there is no account for that email yet. …") and in one more line on the "link sent" screen ("If you have no account yet and nobody has invited you, the link will not arrive: {app} opens soon."), the same for every address. A self-hosted install keeps its messages. `signupNotice()` in `src/lib/server/instance/signups.ts` chooses; who may sign up does not change. `src/lib/sign-in-text.ts` picks the hint under the sign-in options and the provider refusal by it. Proved by `tests/e2e/sign-in-provider.e2e.ts` (the hosted wording, in both languages), `tests/selfhost/install.selfhost.ts` (the self-hosted hint) and `src/lib/sign-in-text.spec.ts` (both choices in both languages, the self-hosted provider refusal among them, which no browser test reaches since the second end-to-end app runs with plans). Before the setup of a self-hosted install is done, nobody can sign up or sign in except the admin the setup wizard signs in directly ([decision 0024](../decisions/0024-setup-code-and-first-admin.md)).
- **The account of a team space** can never be signed into, by any method: no session is ever created for it.
- **A request without a connection address** (SvelteKit cannot give one, for example a dev-server warm-up request) never fails: it counts as one shared unknown client, `0.0.0.0`, for every limit by client address, ours and Better Auth's, so it is never exempt; the first one in a process is logged at debug level (`socketAddress` in `src/lib/server/rate-limit/client-ip.ts`).
- **Request limits (built 2026-11-26, [decision 0040](../decisions/0040-rate-limits-in-postgresql.md)).** Sign-in links: 5 per 15 minutes per recipient address and 100 per 15 minutes per client address. Review password attempts: 20 per 15 minutes per client address and 5 per 15 minutes per account, after which the account stays locked for 15 minutes after the last attempt. Opening sign-in links: 120 a minute per client address. Past a limit the page says "Too many requests. Try again in a few minutes." Counts live in PostgreSQL, shared by every instance; the client address follows `TRUSTED_PROXIES`.
- **Instance settings need a recent sign-in** ([decision 0043](../decisions/0043-instance-settings-need-a-recent-sign-in.md)): saving `/settings/instance` needs a session from the last 10 minutes; the page sends a sign-in link back to itself or uses a passkey.
- **Continuing to a page.** `/login?next=<page>` continues to that page after any method (magic link, provider, passkey), and a signed-in visitor goes there at once. Only the pages listed in `src/lib/server/sign-in/next.ts` are accepted (today `/settings/team`, for the team trial on the pricing page, which sends someone without a team on to the team offer of the plan page); anything else ends on the notes as usual, so the parameter cannot redirect to another site ([decision 0053](../decisions/0053-pricing-page-four-plans-and-amounts-in-configuration.md)). An assistant's authorization request still takes precedence.
- Sign-in is handled by Better Auth ([decision 0013](../decisions/0013-better-auth-oauth-provider.md)).
- The OAuth consent screen for assistants comes after sign-in. A person who is not signed in is sent through sign-in first, by any of the three methods, and then back to consent ([connections and OAuth](connections-and-oauth.md)).
- The sign-in pages and emails are available in Portuguese and English ([i18n](i18n.md)).
- In development, magic-link emails go to the dedicated MailPit, and end-to-end tests read them from its API ([development](../operations/development.md)). Provider sign-in is tested against a small OpenID Connect provider of our own, and passkeys with Chrome's virtual authenticator ([testing](../operations/testing.md)).

## Open questions

- Lifetime and single-use rules of a magic link.
- Whether to offer passkeys in the email field's autofill (conditional UI).
- Whether one instance needs more than one sign-in provider.

## Related

- [Connections and OAuth](connections-and-oauth.md)
- [Emails](emails.md)
- [i18n](i18n.md)
- [Self-hosting](self-hosting.md)
