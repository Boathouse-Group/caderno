---
date: 2026-11-28
origin: engineering (2026-11-28)
status: accepted
---

# 0084 SMTP credentials only over TLS

## Context

With `SMTP_SECURE=false` (port 587) nodemailer upgrades the connection with STARTTLS only when the server offers it. A network attacker who strips the offer from the server's greeting leaves the connection in clear text, and the app then sends the SMTP login and password over it. The hosted service uses this setting with its SMTP provider, and the instance settings page and the setup wizard offer the same "STARTTLS" choice.

## Decision

- When an SMTP user is set and `SMTP_SECURE` is not true, the transport sets `requireTLS: true`. A server that does not offer STARTTLS makes the send fail, and the app never logs in without encryption.
- With `SMTP_SECURE=true` the connection is TLS from the first byte, so nothing else is needed.
- Without an SMTP user (a local mail catcher in development and CI, a relay on localhost) nothing changes: STARTTLS is used when offered and no credentials exist to protect.
- One function, `smtpTransportOptions` in `src/lib/server/smtp-transport.ts`, builds the options. The mailer (`mail.ts`) and the "send test email" of the instance settings and the setup wizard (`sendTestEmail` in `instance/settings.ts`) both use it, so they follow the same rule. No new setting: the existing user and security fields decide.

## Consequences

- A relay that needs a login but offers no STARTTLS (for example port 25 inside a private network) no longer works. Its operator uses a server with TLS, or drops the login if the network is trusted.
- A server without STARTTLS makes the send fail with a connection error, and the test email shows the same failure before the settings are saved.

## Alternatives considered

- **`requireTLS` always.** Breaks the development MailPit and CI, which have neither TLS nor a login. Rejected.
- **A new setting to opt out.** Adds a way to send credentials in clear text for a case the product does not need. Rejected.
- **Leave it to the network.** The attack needs only a position on the path to the SMTP server. Rejected.
