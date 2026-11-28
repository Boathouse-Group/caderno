---
date: 2026-11-26
origin: PM, to be reviewed by the owner (fourth-milestone brief)
status: accepted
---

# 0033 Team-trial email categories, pause notice, team billing and the stop after E3

## Context

[Decision 0030](0030-categories-of-the-remaining-emails.md) set the categories of the remaining emails and left five questions for the PM: the categories of flow F, who gets F1, the pause, billing for paid teams, and what stops after E3. The PM answered all five and approved the default of `TEAM_CREATION`.

## Decision

1. **Flow F categories.** F0, F23, F28, F30 and F37 are service emails: F0 starts the team, and the others announce a change in the account's state (the team space becoming read-only). F1, F3, F7 and F14 are marketing. This replaces the flow F part of decision 0030.
2. **F1 goes only to admins.** Invitees get the one invitation email.
3. **The pause.** During a pause the notebook is on the free plan, and the plan comes back by itself at the end. Seven days before the pause ends, a service email says that the plan and its billing come back.
4. **Billing for paid teams** is simulated like the personal plan's: renewal notices, and a failed payment with reminders. On day 14 of a failed payment the team space becomes read-only with export, and members' personal notebooks return to the free plan. Nothing is deleted.
5. **After E3** every marketing email stops for that person until their assistant is active again. Service emails continue.
6. **`TEAM_CREATION`** defaults to the instance admin only on self-hosted installs (approved as built, [decision 0029](0029-team-plan-choices.md)).

## Consequences

- An admin without the marketing consent still learns how the team starts and when the space will turn read-only.
- A team whose payment fails ends in the same state as a trial that ends without payment, so both share one read-only path.
- The marketing pause after E3 is a per-person state the engine checks before every marketing email.

## Alternatives considered

- **Keeping F0 and F37 as marketing** (decision 0030): respects consent strictly, but an admin could miss that the space will turn read-only.
- **Ending a paid team at once on a failed payment:** simpler, but harsher than the personal plan's 14 days.
