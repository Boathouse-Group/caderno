---
date: 2026-11-26
origin: engineering (2026-11-26), building decision 0033
status: accepted
---

# 0034 Team billing on the team's own account, and the marketing pause after E3

## Context

[Decision 0033](0033-email-review-and-team-billing.md) asks for simulated billing of paid teams like the personal plan's ([decision 0031](0031-simulated-billing-state.md)), a notice before a pause ends, and a stop of every marketing email after E3 until the assistant is active again. It leaves open where a team's billing lives, which emails a paid team's admins get, and how the engine tells that a person is in the marketing pause.

## Decision

- **The team's billing is a `subscription` row of the account that owns its space** ([decision 0027](0027-team-space-owned-by-its-own-account.md)), with the plan id `team`. The billing clock treats it like a person's row: renewals, a failed payment, its 14 days. Every team checkout (the first, a change of seats, or one after the space turned read-only) "charges" at once and starts a new period, like the personal checkout. The team checkout now asks for monthly or yearly billing. A team paid before this row existed gets its first period when the development tool is used on it.
- **Day 14 of a failed payment sets the team to `lapsed`**, a new value of `team_status` (migration `0010`). `teamState` reads it as `ended`, the state of a trial that ended without payment, so the read-only space, the export, the refused invitations and restores, and the members' return to their own plan all come from the one existing path. A checkout sets the team back to `active`. Nothing is deleted.
- **Team variants of flow D**, all service emails: D1T and D2T (yearly renewal, 30 and 7 days before), D3T, D4T and D5T (failed payment, days 0, 3 and 7) go to the team's admins; D6T (day 14, the space is read-only) goes to every member, as F30 does, because the change reaches their own plan. They use the delays of D1 to D6 and their own texts, which name the team and lead to `/settings/team`. A paid team has no cancellation, pause or win-back (D7 to D10), since a team cannot be ended in v1.
- **Admin tools on the team page.** "Try the payment again" (any admin, while the payment is past due) and, with `DEV_TOOLS`, "Simulate a failed payment" (admins of a paid team only). Both write the audit log: `payment_failed` (system), `payment_recovered` (the admin) and `plan_lapsed` (system).
- **D10** is the pause notice: 168 hours before `paused_until`, a service email to the person, once per pause.
- **The marketing pause is read from the email log.** A person is in it while an E3 of theirs was sent after the last use of any of their connections (`email_log.sent_at` later than the newest `connection.last_used_at`). `sendFlowEmail` skips every marketing email then, and the news list leaves the person out of its audience, so they get an issue that is still open once their assistant is back. Service emails and the releases list (H2, its own opt-in) go on.

## Consequences

- A team whose payment fails and a trial that ends look the same to every reader of `teamState`; the team page tells them apart (`endedBy`) only for its texts.
- The engine runs one extra query before each marketing email.
- A real provider (Stripe) can write the same rows for teams as for people.

## Alternatives considered

- **Billing columns on `team`**: avoids a second meaning of the `subscription` table, but duplicates the clock, the reminders and the 14 days.
- **Reusing the D ids for teams**: their texts speak of "your notebook" and "the free plan" and lead to the plan page, which is wrong for a team.
- **A per-person flag set when E3 goes**: one more column and a second place to clear it; the email log already holds the moment.

## Later changes

Two points were replaced by [decision 0051](0051-seat-changes-and-lapsed-team-emails.md), after the PM's answers in [decision 0049](0049-share-acceptance-and-fifth-milestone-answers.md): a change of seats keeps the current period, and D6T goes to the admins only, followed by D8T 30 days later.
