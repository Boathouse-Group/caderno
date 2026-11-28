---
date: 2026-11-28
origin: product (owner decision 2026-11-28)
status: accepted
---

# 0080 No team trial without the team checkout

## Context

[Decision 0077](0077-team-checkout-by-configuration.md) turned the team purchase off by configuration and left the trial on, so the hosted service could offer teams with no payment. A trial that ends turns the team space read-only until an admin chooses the plan, and with the checkout off there is no plan to choose: the trial's end, its emails and the plan page's texts would point to a step that does not exist.

## Decision

With `teams.checkout` off or absent, no team can be started on a service with plans, not even a trial:

- `teamTrialTerms()` gives no trial and `teamOffered()` is false, so the plan card has no team offer and no "Move to Team"; invitations a person received still show, with Join and Decline.
- `createTeam` refuses a trial with `disabled`, as it refuses a paid team, so a form posted without the page starts nothing and leaves the account's one trial unused.
- The pricing page's team card keeps its price and features, shows no trial terms, and its button is "Talk to us" to the `/empresas` contact form, the existing text of the Enterprise card. `/equipas` shows no trial terms and its call to action is the same "Talk to us".
- `/settings/team` keeps sending someone without a team to the plan page, which now opens on the plan card with nothing to start.
- The homepage's line for the team plan drops "You can try it free" (`home_plan_team_no_trial`, the same text without that sentence), proposed copy awaiting the owner's approval.

A team whose trial began while the checkout was on goes on to its end as before. A self-hosted install, without plans, is unchanged.

## Consequences

- The hosted service before payments shows the team plan and its price and sends companies to a person, with no button that leads nowhere.
- The second end-to-end app (project `providers`) runs with `config/plans.e2e-providers.json`, the end-to-end plans with `teams.checkout` off, and `tests/e2e/team-checkout-off.e2e.ts` covers these pages and the refusals.
- The texts for a trial that ended with the checkout off ("choose a plan below to write again") stay as [decision 0077](0077-team-checkout-by-configuration.md) left them; only trials started before the checkout was turned off can reach them.

## Alternatives considered

- **Keep the trial and let it end read-only.** The admin is then asked to choose a plan that cannot be bought. Rejected.
- **Hide the team card on the pricing page.** The owner wants the amounts shown, and the card describes what companies can ask for. Rejected.
- **A new text for the team card.** "Talk to us" already says what the button does, on the card next to it.
