---
date: 2026-11-28
origin: product (owner decision 2026-11-28)
status: accepted
---

# 0085 Sign-in by a code in the email, with the link as a second option

## Context

On the hosted service the email provider rewrites the links of every email for click tracking. Its tracking domain fails, so the sign-in link does not open, and the tracked copy hands the sign-in token to the provider. People also want to read the email on the phone and sign in on the computer, which a link cannot do: it signs in the browser that opens it.

## Decision

- **One sign-in email, code first, link second.** The email has a 6-digit code to type on the sign-in page, then the link, which signs in on the device that opens it, the expiry and "if you did not ask for this, you can ignore this email". There is no second email. The sign-in page asks for the code after the email step.
- **Built with Better Auth's `emailOTP` plugin next to `magicLink`** ([decision 0013](0013-better-auth-oauth-provider.md)). The magic-link sender (`src/lib/server/auth.ts`) makes the code with the plugin's server-only `createVerificationOTP` (`createSignInCode` in `src/lib/server/sign-in/code.ts`) and sends both in one email (`sendSignInEmail` in `src/lib/server/emails.ts`). The code is stored only as a hash (`storeOTP: 'hashed'`), in Better Auth's `verification` table: no migration.
- **The same gate as the link.** The email goes only where `maySendSignInLink` allows, so an address that may not sign up receives nothing and the page looks the same. A code is made for every address all the same, as the link's token already was: a typed code then gets the same answers (wrong, too many tries, expired) whether or not the address may sign in, and guessing one reaches the account rule, which refuses.
- **The plugin's HTTP routes are closed** (`EMAIL_OTP_HTTP_PATHS` in Better Auth's `disabledPaths`). Its send route would email a code without the link and without our gate, and its other routes (email verification, password reset, email change) are flows we do not have. The page creates codes through the server-only API and checks them with `auth.api.signInEmailOTP` from its form action, behind our own limits; the plugin's `sendVerificationOTP` refuses to run. Closing them also leaves Better Auth's limiter nothing of the plugin to count, so the limits are ours alone.
- **10 minutes, once, 3 tries.** The code and the link both expire after 10 minutes (the link had Better Auth's 5) and each works once. A code allows 3 tries; the third wrong one says to ask for a new code, and a new code replaces the one before. Signing in by the code ends the links of that address, and signing in by a link ends its code (`discardSignInEmails`, a `session.create.after` hook), so a link copied by a tracking service dies as soon as the person types the code.
- **Limits** ([decision 0040](0040-rate-limits-in-postgresql.md)): requesting the email keeps `signin_ip` and `signin_email`; typing a code counts against `signin_code_ip` (100 per 15 minutes per client address) and `signin_code_email` (10 per 15 minutes per address, the tries of a few codes).
- **New accounts** pass `databaseHooks.user.create.before` with `accountRefusal`, as with the link: closed sign-ups stay closed.
- **Without scripts.** Both steps post to the page's own address, so an assistant's signed authorization or `next` travels with them, and the code signs in and continues to the same place as the link. The code field has `autocomplete="one-time-code"` and `inputmode="numeric"`; "Send me a new code" posts the email step again, and "Use another email" is a plain request for the page.
- **Unchanged:** passkeys, the OpenID Connect provider, and the setup wizard, which captures the link without an email. The instance settings' new sign-in ([decision 0043](0043-instance-settings-need-a-recent-sign-in.md)) keeps an email with only the link, since its page has no field for a code.
- **The "link sent" line of [decision 0078](0078-the-hosted-service-says-it-opens-soon.md)** now speaks of the email: "If you have no account yet and nobody has invited you, the email will not arrive: {app} opens soon." / "Se ainda não tens conta e ninguém te convidou, o email não chega: o {app} abre brevemente."

## Consequences

- The sign-in works when the link is broken by tracking, and on another device than the one that reads the email.
- A 6-digit code can be guessed with luck: 3 tries per code and 10 per address every 15 minutes keep the odds near one in a thousand for one address over a whole day of trying, and every try is counted and logged past the limit.
- Asking for codes for someone else's address replaces their code (at most 5 times in 15 minutes, `signin_email`); the link of each email still works until it is used or expires.
- The plugin's stored identifier (`sign-in-otp-<email>`) is read by our code to tell a wrong code from a spent or missing one; an upgrade of Better Auth that changes it is caught by `src/lib/server/sign-in/code.spec.ts`.
- The texts were written for the owner's approval before any push.

## Alternatives considered

- **Leave the plugin's send route open, behind the same gate.** It would be a second door to the same email, with its own limiter and without the link; closing it is simpler and shuts nothing anyone uses.
- **A second email with the code.** Rejected by the owner: one email.
- **Turn click tracking off at the provider.** It helps the hosted service only, and a self-hosted install's provider may do the same; the code does not depend on it.
- **No code for addresses that may not sign up.** A typed code would then answer "expired" for them and "wrong" for real accounts, which tells the two apart.
