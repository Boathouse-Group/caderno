---
date: 2026-11-28
origin: product (owner decision 2026-11-28)
status: accepted
---

# 0079 The team plan's numbers in the configuration

## Context

The minimum of seats a team buys, the trial's days and the trial's seats were constants in `src/lib/teams.ts` ([decision 0026](0026-team-space-and-administration.md), [decision 0053](0053-pricing-page-four-plans-and-amounts-in-configuration.md)), and the wiki and two decision pages stated them. They are commercial terms of the hosted service, like the plan sizes and the prices, which already live only in configuration outside the repository, and the repository is about to become public.

## Decision

The three numbers move to the `teams` section of `PLANS_CONFIG`, which only the hosted service sets:

- `minSeats`: the fewest seats a team may buy, a whole number from 1, 1 when absent. A file with `minSeats` above `maxSeats` is refused at load.
- `trial`: `{ "days": …, "seats": … }`, both whole numbers from 1. Absent, there is no trial: no page offers one and `createTeam` refuses it with `disabled`.

`seatRange()` and `teamTrialTerms()` in `src/lib/server/teams/teams.ts` read them for the trial, the checkout, the plan page, the pricing page and `/equipas`, and every text that states one of them (the trial's terms, "for teams of N people or more", the seat hints) takes it from there. The pricing page's "for teams of N people or more" shows only when the minimum is above 1. Without a trial to start, the pricing page's team card and `/equipas` lead to the business contact form ("Talk to us"). `src/lib/teams.ts` keeps only the shared types.

The repository's example and end-to-end plans files hold placeholder values, never the hosted ones. Past decision pages that stated the hosted numbers lose them in place, with a line pointing here.

## Consequences

- A self-hosted install (no `PLANS_CONFIG`) keeps having no trial and no minimum of seats.
- A hosted plans file without the new keys gets no trial and a minimum of one seat. The hosted file needs `minSeats` and `trial` before this ships, or the trial disappears from the service.
- The seat schema of the checkout form accepts from one seat; the configured minimum and maximum are checked on the server.
- The trial emails (flow F) keep their IDs, and their delays follow the trial's length ([decision 0082](0082-the-trial-emails-follow-the-trial-length.md); corrected in place, the first text kept fixed delays and skipped what fell after a short trial's end) ([emails](../features/emails.md)).

## Alternatives considered

- **Keep the constants and remove only the numbers from the wiki.** The code is public too, so the numbers would stay readable in it. Rejected.
- **A separate file for the team terms.** One more file to deploy, while `PLANS_CONFIG` already holds the team plan's `memberPlan`, `maxSeats` and `checkout`. Rejected.
- **Required keys.** A hosted file without them would stop every page that reads the plans. Rejected for defaults that offer less, never more.
