---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0031 Simulated billing state and the development tools

## Context

Flow D reacts to renewals, failed payments, cancellations and the end of a paid plan ([emails](../features/emails.md)). Payments stay simulated, with no provider and no keys ([plans and limits](../features/plans-and-limits.md)), so nothing produces those events. They have to exist in the database, and a person testing the app has to be able to cause a failed payment.

## Decision

- **A `subscription` row per person with a paid plan** (`src/lib/server/billing/subscription.ts`): plan, monthly or yearly billing, status (`active`, `past_due`, `paused`, `ended`), the end of the paid period, a cancellation at the end of the period with its reason, a planned pause, when a payment failed, and when and why the plan ended. The simulated checkout starts it and "charges" at once.
- **The billing clock runs in the email tick.** At the end of a period it renews (always successfully), ends a cancelled plan or starts a pause. A pause puts the notebook on the free plan for one to three months and then brings the plan and its billing back. A failed payment keeps the plan for 14 days (the D6 delay) and then moves the notebook to the free plan. Nothing is ever deleted.
- **Cancelling ends the plan at the end of the paid period.** A plan with a failed payment, a paused plan, or a plan from before this table existed ends at once.
- **Development tools behind `DEV_TOOLS`.** A failed payment only happens through a button on the plan page, and `POST /dev/email-tick` runs the timed emails at a chosen moment. Both exist under `pnpm dev` and in a build only with `DEV_TOOLS=on` (the end-to-end tests in CI); the app warns at start when they are on in a build. `DEV_TOOLS` accepts only `on` or `off`. With a chosen moment the tick only acts on the signed-in person's own account and on teams they administer.
- **Team plans are not part of it yet.** A paid team has no renewal or failed payment; flow D covers the personal plan.

## Consequences

- The real provider ([Stripe](https://github.com/Boathouse-Group/caderno/issues/14)) can later write the same states from its webhooks, and flow D stays as it is.
- End-to-end tests move time by changing dates in the database, then run the scheduler through the development endpoint.

## Alternatives considered

- **Dates on `user_plan`**: one table less, but the plan and its billing history are different things, and a pause or a cancellation needs the plan to come back.
- **Ending the plan at once on cancellation** (as before): simpler, but the person loses what they paid for.
- **A failed-payment switch in configuration**: it would fail renewals for everyone and cannot be tested per person.
