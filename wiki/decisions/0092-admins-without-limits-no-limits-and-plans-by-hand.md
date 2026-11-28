---
date: 2026-11-28
origin: product (owner plan for the Admin tab, 2026-11-28; NO_LIMITS as a variable by the owner the same day)
status: accepted
---

# 0092 Admins without limits, NO_LIMITS, and plans set by hand until a date

## Context

The people who run the hosted service should not meet its limits, the owner wants a way to lift every limit at once (an opening or an incident), and an admin needs to give a person a plan without a checkout, sometimes for a while.

## Decision

- **Admins never have limits.** `getPlan`, the one place every limit check reads, returns every limit off for an admin (`unlimited: 'admin'`), the storage cap included; the plan's id stays, so the plan page and billing read as before.
- **`NO_LIMITS=on` removes every limit for everyone** (`unlimited: 'everyone'`), through the same place. It is an environment variable only (`on` or `off`, unset is off, anything else stops the start): the Admin tab shows it as a checked switch that cannot be changed, with a line that it comes from the configuration, and does not show the option at all while it is off. The owner chose a variable over a switch in the database, so lifting the limits is a deployment, not a click.
- **A plan set by hand** is `user_plan.plan` with `plan_ends_at` and `plan_set_by`. `getPlan` treats the plan as the default one from that moment; no job changes the row. A checkout or any other plan change clears both columns; the person cannot cancel a plan an admin set.
- **Self-hosted installs are unchanged**: without `PLANS_CONFIG` there are no plans and no limit checks, and the Plan tab keeps "This installation has no limits." and the team offer.

## Consequences

- Each limit check makes one more small query (whether the person is an admin).
- The end date is a day; the plan ends at 00:00 UTC of it.

## Alternatives considered

- **A database switch in the tab** for "no limits for everyone". Built first, then replaced by the variable at the owner's request before it was committed.
- **A scheduled job that ends hand-set plans.** The date in the row is enough.
