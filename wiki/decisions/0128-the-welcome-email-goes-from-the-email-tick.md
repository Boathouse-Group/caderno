---
date: 2026-11-30
origin: engineering (issue #47, 2026-11-30)
status: accepted
---

# 0128 The welcome email goes from the email tick

## Context

The welcome email (A1, [emails](../features/emails.md)) was sent over SMTP in Better Auth's `user.create.after` hook, inside the sign-up request: the code, the link or the provider's callback waited for the SMTP server's answer before the first page. The measurement of [decision 0112](0112-starter-notes-written-in-one-transaction.md) left it out, because the tests mock the email. The issue asked for a measurement with and without it, and for a sign-up that a failed or slow SMTP server never slows or breaks, with the email still sent once ([#47](https://github.com/Boathouse-Group/caderno/issues/47)).

**Method.** There is no access to the hosted service's SMTP server for a measurement, so it was measured in development. `scripts/welcome-email-timing.spec.ts`, skipped in the suite and run alone with `MEASURE_WELCOME=1`, times a whole sign-up by code in-process (`auth.api.signInEmailOTP`, as in decision 0112) on the test database, with the real SMTP transport against three servers: the development MailPit, a local server that answers every SMTP command after 2 seconds, and a local server that refuses every recipient (550). The two local servers start and stop with the file.

Sign-up time in milliseconds, median (p10 to p90):

|                                     | Before (A1 in the request)   | After (A1 from the tick) |
| ----------------------------------- | ---------------------------- | ------------------------ |
| MailPit, n = 30                     | 123.9 (118.3 to 129.4)       | 78.9 (77.6 to 84.4)      |
| SMTP answering after 2 s, n = 5     | 12113.1 (12101.8 to 12119.7) | 76.8 (76.2 to 77.6)      |
| SMTP refusing the recipient, n = 15 | 98.6 (93.5 to 107.0)         | 77.1 (76.1 to 79.2)      |

Before, every sign-up sent its email during the request (39 delivered, 17 refused); after, none did, and the next tick delivered the 56 welcome emails to MailPit in one pass (2.8 s), and the tick after it none. With MailPit the email was about 45 ms of a 124 ms sign-up. A slow server held the sign-up for the whole SMTP exchange: six answers of 2 s each. The app sets no SMTP timeouts, so nodemailer's defaults apply (30 s for the greeting, 10 minutes of silence on the socket), and a server that stops answering would have held the sign-up for minutes.

## Decision

- **The sign-up marks the email due.** The `user.create.after` hook sets the milestone `user_milestone.welcome_due_at` (migration `0021`), after the email preferences, so the email goes in the language of the sign-up. It sends nothing. The review account, which never got A1, is not marked.
- **The email tick sends it.** Flow A's first rule in `runEmailTick` sends A1 to accounts whose `welcome_due_at` has passed, in the last 60 days, without an A1 in `email_log`. The default tick runs every minute, so the email arrives within about a minute of the sign-up.
- **Once.** The mark is in the database, so a restart between the sign-up and the tick changes nothing: the next tick of any instance sends it. Two instances never send it twice: the tick runs under the advisory lock, and `sendFlowEmail` claims the key `A1` in `email_log` (unique per person and key) before it sends.
- **Failures follow every lifecycle email.** A send the SMTP server refuses is recorded in `email_failure` ([decision 0094](0094-the-status-section-and-email-send-failures.md)), frees its key, and the next tick tries again. A slow server holds up only the tick.
- **Only new accounts.** An account from before this change has no `welcome_due_at` and never gets A1 from the tick, even when its welcome email failed or was turned off at its sign-up.
- **Unchanged.** A1 stays a service message ([decision 0022](0022-first-steps-emails-are-service.md)) with the same text and button. The first page after sign-up never depends on it.

## Consequences

- A sign-up by code takes about 78 ms in-process whatever the SMTP server does; the link and the provider's callback run the same hook.
- The welcome email needs the scheduler: an installation where every instance sets `EMAIL_SCHEDULER=off` sends none, as it already sent none of the other timed emails.
- A send that the process does not finish (the process ends during the SMTP exchange) keeps its claim in `email_log` and is not sent again, as for every lifecycle email.
- The end-to-end tests' `signUp` helper runs the tick for the new account (`POST /dev/email-tick` with the current time), and `waitForEmail` skips the welcome email unless a test asks for it.

## Alternatives considered

- **Changing nothing.** About 45 ms per sign-up with a nearby SMTP server, but a slow or silent server held the sign-up for seconds or minutes. Rejected: the issue's second criterion.
- **Sending in the background of the request.** The sign-up would not wait, but a restart before the send would lose the email, and nothing would try a failed send again. Rejected.
- **A timeout on the inline send.** Bounds the wait but still adds the SMTP exchange to every sign-up, and a send cut off by the timeout is lost. Rejected.
- **Sending A1 from the tick to every recent account without one.** No new column, but an account whose welcome failed or was off before this change would get it now. Rejected for one nullable column.
