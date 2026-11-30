---
date: 2026-11-30
origin: product owner (issue #34, 2026-11-30), details by engineering
status: accepted
---

# 0121 Passkeys in the email field's autofill, next to the button

Answers [#34](https://github.com/Boathouse-Group/caderno/issues/34). Supersedes in part [decision 0037](0037-passkeys-added-by-signed-in-people.md), which left conditional UI for later. Everything else in it stands.

## Context

The sign-in page offers passkeys through an explicit button, "Sign in with a passkey", because browser support for conditional UI (passkeys in the autofill of a field, WebAuthn conditional mediation) varied in 2026-11-26. The support table of passkeys.dev (<https://passkeys.dev/device-support/>, "Last Updated: Sep 21, 2026", read 2026-11-30), row "Autofill UI (Conditional Get)", lists: macOS Safari 16.1+, Chrome 108+, Firefox 122+ and Edge 122+; Windows 11 22H2+ Chrome 108+, Firefox 122+ and Edge 122+; iOS and iPadOS 16.1+ Safari, Chrome, Edge and Firefox; Android Chrome 108+ and Edge 122+.

Each conditional request asks Better Auth's `/passkey/generate-authenticate-options` for a challenge, which writes one `verification` row and a signed challenge cookie, both for 300 seconds (the plugin's `MAX_AGE_IN_SECONDS`). A second request replaces the cookie, so two requests in flight at once can leave the browser with the wrong challenge.

## Decision

- **The email field is `autocomplete="email webauthn"`.** Where the browser supports conditional mediation (`browserSupportsWebAuthnAutofill`), the page starts one conditional request after hydration; elsewhere it asks the server for nothing. A person who picks a passkey in the suggestions signs in with no email, and the page loads again as after the button, so `?next` and an assistant's authorization continue the same way.
- **The button, the code and the link stay**, for every browser. Without scripts the page is as before, apart from the attribute. People without passkeys see nothing new. No new text.
- **One request at a time, stopped by everything else on the page.** The request waits while the email step is idle. It is aborted when the email form is sent, when the code step shows, and when the person uses the button; it starts again when the email step is idle once more (a failed send, "Use another email", a button ceremony that did not sign in, a refused passkey), after 250 ms without change, so an email post that turns into the code step never starts one in between.
- **The abort is explicit.** `@simplewebauthn/browser` aborts an earlier ceremony when a new one starts, but only once the earlier one has registered its abort signal, a moment after it began, and nothing aborts the request for options. So the page runs the conditional ceremony itself (`src/lib/passkey-autofill.ts` and `src/lib/passkey-autofill-browser.ts`, with the plugin's routes through `authClient.$fetch`), and a stop waits for a request for options to end, starts no ceremony after it, and aborts a ceremony through `WebAuthnAbortService` until it has ended. The button's own request for options goes out only after that, so its challenge cookie is the last one.
- **Messages.** A passkey picked in the suggestions that the server refuses shows `login_passkey_failed`, under the button as for the button. A cancelled, aborted, expired or otherwise ended request shows nothing, and so does a request for options that failed.
- **Expiry and restarts.** A waiting request is aborted 30 seconds before its challenge expires (270 seconds after it started), so a passkey picked later never meets a missing challenge. The next one starts at the first sign of the person on the page (a pointer move or press, a key, focus, the page shown again). A request the browser or the server ended starts again the same way, no sooner than 270 seconds after the one before. A page left open with nobody there makes no new request.
- **Cost and limits.** One page view makes one request, plus at most one per 270 seconds while someone is on the page, plus one after each of the person's own actions above. Each writes one `verification` row that expires after 300 seconds and that the tick's `pruneExpired` deletes about a minute later ([decision 0076](0076-expired-personal-data-deleted-by-the-tick.md)); signing in consumes it at once. `/passkey/generate-authenticate-options` and `/passkey/verify-authentication` have no rule of ours, so Better Auth's default applies to them: 100 requests per 10 seconds per client address and path, counted in PostgreSQL with our other limits ([decision 0040](0040-rate-limits-in-postgresql.md)), off with `RATE_LIMITS=off`.

## Consequences

- On a device with a passkey, choosing the email field is enough to sign in, and the button still works where autofill does not.
- `@simplewebauthn/browser` is a direct dependency, on the same version the passkey plugin uses, so the page and the plugin share one abort service.
- A test cannot pick a passkey in the browser's own autofill list, so the end-to-end test watches the requests (one after hydration, aborted by the email post, the code step and the button, started again when the email field is back, none without support or scripts), and the rules are proved without a browser. Proved by `src/lib/passkey-autofill.spec.ts` (start once, the three aborts, the stop that waits and aborts until the ceremony ends, the expiry and the restart at the person's next move, no restart for a page left open, a refused passkey, sign-in), `src/lib/server/passkey-autofill.spec.ts` (one `verification` row and a cookie for 300 seconds, deleted by `pruneExpired`, Better Auth's default limit) and `tests/e2e/passkey-autofill.e2e.ts`.

## Alternatives considered

- **`authClient.signIn.passkey({ autoFill: true })`.** The plugin's call takes no abort signal and starts the ceremony as soon as the options arrive, so a stop could not keep a late conditional ceremony from aborting the button's, or its cookie from replacing the button's challenge.
- **Restarting on a timer when the challenge expires.** Simpler, but a page left open would write a row every few minutes for nobody.
- **Leaving it for later again.** Every browser in the table above supports it, and the button stays for the rest.
