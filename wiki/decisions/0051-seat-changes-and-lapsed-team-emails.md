---
date: 2026-11-26
origin: engineering (2026-11-26), building decision 0049
status: accepted
---

# 0051 Seat changes keep the period, and a lapsed team gets two emails

## Context

[Decision 0049](0049-share-acceptance-and-fifth-milestone-answers.md) says that changing the number of seats keeps the current billing period with a proportional adjustment, and that a team whose payment lapsed gets a service email to its admins when the space turns read-only and a reminder 30 days later. Until now every team checkout, a change of seats included, started a new paid period ([decision 0034](0034-team-billing-and-the-marketing-pause.md)), and the read-only notice (D6T) went to every member. The repository holds no prices, so the adjustment cannot be shown as an amount from code alone.

## Decision

- **When a change of seats keeps the period**: the team is paid (`active`) and its subscription is `active`. The checkout then changes the seats and the invoice details only; the period end and the monthly or yearly billing stay. A checkout that ends a trial, brings back a lapsed team or follows a failed payment starts a new period, as before.
- **The proportional adjustment** (`prorateSeats`, `src/lib/billing/proration.ts`, shared by the server and the page): the seats added or removed count for the whole days left in the period, a started day counted as left, over the days of the whole period (the period start is one month or one year before its end). With an amount for one seat and one period, the adjustment is `seats × amount × days left ÷ days`, rounded to cents: a charge now for added seats, a credit taken off the next renewal for removed ones. Payments stay simulated, so nothing is charged.
- **Amounts come from the hosted pricing configuration only**: an optional `amounts` section in the file at `PRICING_CONFIG`, per plan id, with an ISO currency and a `month` and `year` amount. Without it the checkout shows the share of the period in words: "The 3 new seats are charged only for the remaining 12 of 30 days of this period." The page shows the adjustment as the seats change (a `role="status"` line) and again after the change; the audit log records the days left, the days and the amount.
- **The emails of a lapsed team go to its admins only**: D6T on the day the space turns read-only, saying how to export it (the team page, Export) and how to write in it again (choose the team plan again under "Plan and seats"), and D8T 30 days later (720 hours from the lapse, the usual 48-hour window), the last one, only while the team is still lapsed. Both are service emails. Nothing else follows: no win-back, no marketing.

## Consequences

- An admin who adds a seat late in a period sees what part of the period it covers before confirming.
- Members no longer get an email when the team lapses; the team page and the read-only space tell them.
- A real provider (Stripe) can compute the same proration from the same inputs, or replace it with its own.

## Alternatives considered

- **A new period on every change of seats** (as built before): simple, but it moves the renewal date and charges a whole period again, which decision 0049 rules out.
- **Prorating by the second**: exact, but "12 of 30 days" is what a person can check, and the amount matches the words.
- **Prices in `config/plans.*.json`**: plan sizes live there for tests; prices belong with the hosted pricing file, outside the repository.
- **D6T to every member** (as built before): the PM's answer names the admins, who are the ones who can export and restore.

## Related

- [Teams](../features/teams.md)
- [Plans and limits](../features/plans-and-limits.md)
- [Emails](../features/emails.md)
