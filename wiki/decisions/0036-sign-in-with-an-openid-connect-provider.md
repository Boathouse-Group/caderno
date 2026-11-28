---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0036 Sign-in with one OpenID Connect provider, Google by default, linked only on verified emails

## Context

[Sign-in](../features/sign-in.md) listed Google as a v1 method. The hosted service will use Google, and a self-hosted install may want its own identity provider (Keycloak, Authentik) instead. There are no Google credentials yet, so the feature must be ready by configuration alone and be proved without Google or the network. A provider sign-in can also create accounts, so it has to obey the sign-up rules of magic links ([decision 0024](0024-setup-code-and-first-admin.md), [decision 0025](0025-self-hosted-signups-by-invitation.md)), and it can meet a person who already has a magic-link account with the same email.

## Decision

- **One provider, any OpenID Connect provider, Google as the preset.** `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` turn it on; both unset, it is off and the sign-in page shows no button. `OIDC_ISSUER` names the provider (unset: `https://accounts.google.com`), and its discovery document is read from `<issuer>/.well-known/openid-configuration`. `OIDC_NAME` is the button's label (unset: Google, else the issuer's host). They are editable settings of the settings file ([decision 0023](0023-settings-file-and-restart.md)), so the setup wizard and the instance settings page set them, and the environment can pin them. The saved client secret is reused only for the same issuer and client id, like the SMTP password.
- **Better Auth's generic OAuth plugin** with discovery, PKCE, nonce, and `requireIdTokenVerification`: the identity comes from an ID token checked against the provider's keys. The provider id is `google` for Google and `oidc` otherwise; the redirect URI is `<ORIGIN>/api/auth/callback/<id>`.
- **Every new account needs a verified email**, whatever creates it. The `user.create.before` hook refuses an account whose email is not verified (`EMAIL_UNVERIFIED`) before anything else: magic links prove the email, and a provider must send `email_verified: true`. The same hook keeps the sign-up rules for every path: the setup gate, invite-only with its invitations and allow list, and never the address of a team space (`SIGNUP_CLOSED`). The hooks that run after an account is created (milestones, email preferences, pending shares, the welcome email A1) run for provider sign-ups as for magic links.
- **Linking to an existing account.** A provider identity joins the account with the same email only when the provider says it verified that email and the account's own email is verified (every magic-link account is). No provider is trusted without that claim, a different email never joins, and the account's name and picture are not overwritten. A returning person is found by the provider's subject, not by email.
- **Nobody signs in as the account of a team space**: a `session.create.before` hook refuses a session for it, by any method.
- **Refusals are explained on the sign-in page.** Better Auth sends a failed provider sign-in back to `/login?error=<code>`. Unlike the magic-link page, which looks the same for every address ([decision 0025](0025-self-hosted-signups-by-invitation.md)), the page then says that accounts are by invitation, or that the provider did not confirm the email: the person has just proved to the provider that the address is theirs, so the answer reveals nothing to a stranger.
- **The return to an assistant's authorization.** The provider button posts to `/login/provider` with the signed authorization request, Better Auth comes back to `/login` with it, and the page restarts the authorization as it does after a magic link. The error redirect keeps the request too.
- **Tested against a tiny provider of our own** (`tests/e2e/helpers/oidc-provider.ts`), started by Playwright, and a second app configured with it and with invite-only sign-ups. Never a real provider.

## Consequences

- Turning Google on for the hosted service is a configuration change: create a web OAuth client, register the redirect URI, set the two variables.
- A self-hosted admin can use any standard identity provider, and the people of a family or a company sign in with the accounts they have.
- A provider that does not send `email_verified` cannot create accounts or join existing ones; its users sign in with the email link. This is the safe default and is documented for operators.
- Changing the issuer from one provider to another starts new links: accounts are keyed by provider id and subject.

## Alternatives considered

- **Better Auth's built-in Google provider plus a separate generic one.** Two code paths for the same protocol. Rejected: Google is an OpenID Connect provider, and the generic plugin with discovery covers it.
- **Several providers at once.** No one has asked for it; it would multiply settings and buttons. Left for later.
- **Linking whenever the emails match.** Lets anyone who controls a provider account with an unverified address take over the account with that address. Rejected.
- **Trusting Google without `email_verified`.** Google sends the claim; trusting by name would also trust a misconfigured `oidc` provider named the same. Rejected.
- **The magic-link page's silence for refused sign-ups.** The person would be sent back with no reason after proving their email. Rejected, see above.
