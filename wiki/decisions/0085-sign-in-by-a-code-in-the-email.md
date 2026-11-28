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
- **Built with Better Auth's `emailOTP` plugin next to `magicLink`** ([decision 0013](0013-better-auth-oauth-provider.md)). The magic-link sender (`src/lib/server/auth.ts`) makes the code with the plugin's server-only `createVerificationOTP` (`createSignInCode` in `src/lib/server/sign-in/code.ts`) and sends both in one email (`sendSignInEmail` in `src/lib/server/emails.ts`). The code is stored in Better Auth's `verification` table as an HMAC-SHA-256 keyed by a key derived from `BETTER_AUTH_SECRET` (`storeOTP: { hash }`, `hashSignInCode`), and the link's token as a SHA-256 hash (`storeToken: 'hashed'`). A code has a million values, so a plain hash would be reversed in a moment by anyone who reads the table; with the key it is not. Links in flight when this is deployed stop working. No migration.
- **The same gate as the link.** The email goes only where `maySendSignInLink` allows, so an address that may not sign up receives nothing and the page looks the same. A code is made for every address all the same, as the link's token already was: a typed code then gets the same answers (invalid, too many tries) whether or not the address may sign in, and guessing one reaches the account rule, which refuses.
- **One answer for a code that does not work.** A wrong, expired, used or missing code gives the same result (`invalid`, in `codeFailure`) and the same text, "That code is not right or no longer valid. Check the email or ask for a new one.", in the response body and on the page. Otherwise a stranger could tell from "wrong" against "expired" whether someone asked for a code for an address in the last 10 minutes. Only "too many tries" differs, and Better Auth reaches it only through a code that exists and has had 3 wrong tries.
- **The plugin's HTTP routes are closed** (`EMAIL_OTP_HTTP_PATHS` in Better Auth's `disabledPaths`), and so is the magic-link plugin's send route (`MAGIC_LINK_HTTP_PATHS`, `/sign-in/magic-link`); the check of a link (`/magic-link/verify`) stays open. The plugin's send route would email a code without the link and without our gate, and its other routes (email verification, password reset, email change) are flows we do not have. A direct post to the magic-link send route would run our sender and replace an address's code with only Better Auth's per-IP limit and no `signin_email` limit. The page creates codes through the server-only API and checks them with `auth.api.signInEmailOTP` from its form action, behind our own limits; the sign-in page, the setup wizard and the instance settings ask for the email through `auth.api`; the plugin's `sendVerificationOTP` refuses to run. Closing them also leaves Better Auth's limiter nothing of the plugin to count, so the limits are ours alone.
- **10 minutes, once, 3 tries.** The code and the link both expire after 10 minutes (the link had Better Auth's 5) and each works once. A code allows 3 tries; the third wrong one says to ask for a new code, and a new code replaces the one before. Signing in by the code ends the links of that address (`discardSignInLinks`, a `session.create.after` hook), so a link copied by a tracking service dies as soon as the person types the code. Opening a link does not end the code: a mail scanner that follows the links of an email would otherwise spend a code its owner has not tried yet.
- **The email goes out in the background.** The sender does not wait for the mail server, and logs a failure to send. The answer to "Send me a code" then takes as long and says the same for every address, so neither its timing nor an error tells which addresses may sign in. The person no longer sees "We could not send the email" when SMTP fails; a failure that is not about sending (the database, say) still shows it.
- **Limits** ([decision 0040](0040-rate-limits-in-postgresql.md)): requesting the email keeps `signin_ip` and `signin_email`; typing a code counts against `signin_code_ip` (100 per 15 minutes per client address) and `signin_code_email` (10 per 15 minutes per address, the tries of a few codes). `signin_code_email` stays on, with these values, when `RATE_LIMITS=off`: it is the only bound on guessing a code once new codes can be asked for without limit.
- **New accounts** pass `databaseHooks.user.create.before` with `accountRefusal`, as with the link: closed sign-ups stay closed.
- **Without scripts.** Both steps post to the page's own address, so an assistant's signed authorization or `next` travels with them, and the code signs in and continues to the same place as the link. The code field has `autocomplete="one-time-code"` and `inputmode="numeric"`; "Send me a new code" posts the email step again, and "Use another email" is a plain request for the page.
- **Unchanged:** passkeys, the OpenID Connect provider, and the setup wizard, which captures the link without an email. The instance settings' new sign-in ([decision 0043](0043-instance-settings-need-a-recent-sign-in.md)) keeps an email with only the link, since its page has no field for a code.
- **The "link sent" line of [decision 0078](0078-the-hosted-service-says-it-opens-soon.md)** now speaks of the email: "If you have no account yet and nobody has invited you, the email will not arrive: {app} opens soon." / "Se ainda não tens conta e ninguém te convidou, o email não chega: o {app} abre brevemente."

## Consequences

- The sign-in works when the link is broken by tracking, and on another device than the one that reads the email.
- A 6-digit code can be guessed with luck: 3 tries per code and 10 per address every 15 minutes keep the odds near one in a thousand for one address over a whole day of trying, and every try is counted and logged past the limit.
- Asking for codes for someone else's address replaces their code (at most 5 times in 15 minutes, `signin_email`); the link of each email still works until it is used or expires.
- The plugin's stored identifier (`sign-in-otp-<email>`) is read by our code to tell a code with no tries left from any other that does not work; an upgrade of Better Auth that changes it is caught by `src/lib/server/sign-in/code.spec.ts`.
- "Too many tries" still tells a live code from none: three wrong tries at an address with a code end in it, and at an address with none they never do. It costs the stranger three of the ten tries per address every 15 minutes (`signin_code_email`) and spends the person's code, so it is the one answer left that shows a code was asked for.
- The texts were written for the owner's approval before any push. The owner approved them with two edits to the English ones: the intro of the sign-in page ("Enter your email. We'll send you a code to sign in. No password needed.") and the field error ("Enter the {length} digits from the email."). The Portuguese texts stay as written.
- Without scripts, "Send me a new code" that meets the limit comes back with the code field, since the code sent before still works.

## Alternatives considered

- **Leave the plugin's send route open, behind the same gate.** It would be a second door to the same email, with its own limiter and without the link; closing it is simpler and shuts nothing anyone uses.
- **A second email with the code.** Rejected by the owner: one email.
- **Turn click tracking off at the provider.** It helps the hosted service only, and a self-hosted install's provider may do the same; the code does not depend on it.
- **No code for addresses that may not sign up.** A typed code would then answer differently for them and for real accounts, which tells the two apart.
- **Separate texts for a wrong code and an expired one.** Friendlier, but a stranger could tell from them whether a code was asked for an address in the last 10 minutes. The owner chose one text.
- **Opening the link also ends the code.** It kept one email to sign in once, but a mail scanner that opens links would spend a code its owner never tried; the owner chose to keep only "the code ends the links".
- **Wait for the mail server and show "We could not send the email".** An address that may not sign up is never sent, so only addresses that may sign in could show that error, and the wait would show it too. The owner accepted losing that message.
- **The plain SHA-256 of Better Auth's `storeOTP: 'hashed'`.** A million codes are reversed from the table in a moment.
