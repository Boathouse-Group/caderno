---
date: 2026-11-28
origin: engineering (2026-11-28)
status: accepted
---

# 0077 The team checkout by configuration

Partly superseded on 2026-11-28 by [decision 0080](0080-no-team-trial-without-the-team-checkout.md): without the checkout the trial is not offered either. The switch itself and the refusals stand as decided here.

## Context

The hosted service at caderno.io starts without a payment provider, so no simulated checkout or payment may be reachable there, while the pricing page keeps showing the amounts of `PRICING_CONFIG`. Each personal plan already had `checkout` in `PLANS_CONFIG`, off by default. The team plan had no such switch: with a `teams` section, any admin could buy a paid team, buy it after the trial, change its seats or bring a lapsed team back, each a simulated charge that also stores an invoice name, a country and a VAT number. The only way to turn that off was to remove `teams`, which also removes the trial and the team card of the pricing page.

## Decision

The `teams` section of `PLANS_CONFIG` gets `checkout`, a boolean, off when absent, like a plan's `checkout`. Without it:

- `createTeam` refuses a paid team and `checkoutTeam` refuses the purchase after a trial or a lapse and every change of seats, both with `disabled`;
- the team offer of the plan page shows only the trial, and the Team tab shows no plan and seats card unless the team already has billing;
- the trial works as before, charges nothing and asks for no billing data. When it ends the team space is read-only with export.

`config/plans.e2e.json` and `config/plans.example.json` set it on, so the tests and the example keep the purchase.

## Consequences

- The hosted deployment turns every simulated payment off with configuration alone: `checkout` absent or `false` on every plan and under `teams`, and `DEV_TOOLS` unset or `off`. "Try the payment again", renewals and "Resume now" need a subscription, which only a checkout starts, and a failed payment comes only from the development tools.
- A development server whose plans file has a `teams` section without `checkout` no longer offers the team purchase until the file sets it.
- The texts that ask an admin to choose a plan (a trial that ended, the trial emails of flow F) still say so with the checkout off; new copy for that case is not part of this decision.

## Alternatives considered

- **On by default.** Keeps existing plans files unchanged, but a forgotten key in production would expose the simulated checkout. Rejected.
- **Remove `teams` from the hosted configuration.** Turns off the trial and the pricing page's team card too. Rejected.
- **One global switch for every checkout.** The per-plan switch already exists; one more key under `teams` follows it.
