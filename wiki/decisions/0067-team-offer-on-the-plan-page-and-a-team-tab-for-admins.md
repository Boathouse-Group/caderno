---
date: 2026-11-27
origin: product (PM requirement, 2026-11-27) and engineering (2026-11-27)
status: accepted
---

# 0067 The team offer on the plan page, and a Team tab for admins only

## Context

The settings had a Plan tab with the plan card and, in a card of its own, the way to the personal plan, and a Team tab for everyone where teams exist. That tab held the trial and the purchase for someone without a team, the team's view for members, and the administration for admins. The PM asked for the ways up to sit in the plan card, the team offer to open in a window from it, and the Team tab to be only the administration, for the people who administer a team. The product owner was away, so the open details are assumptions, recorded in the [log](../log.md).

## Decision

- **One plan card.** The plan card keeps the plan and its counters and ends with the ways up, in the same card: "Move to Personal" with "Choose Personal" (where the person is not on it), and "Move to Team" with "Choose Team". The separate card for Personal goes. The card for invitations ("Invite a friend, get more room") stays below the plan card, unchanged.
- **The team offer in a window.** "Choose Team" opens a ui-sdk Dialog with what the Team tab showed to someone without a team: the trial and the simulated purchase. The server flows are the same functions, moved into `src/lib/server/teams/forms.ts` and called from the plan page's actions (`teamTrial`, `teamCreate`, `teamCheckout`); after a trial, a purchase or a new team the new admin goes on to the Team tab.
- **Without JavaScript** "Choose Team" is a link to `/settings/plan?team`, which renders the same forms inside the plan card. Their actions are `?team&/<action>`, so a refused form comes back to the offer.
- **The team in the plan card.** Someone with a team sees it in the plan card instead of the offer: name, state, role, the trial's end, the space and "Open the team space". A member also sees the team skills and "Leave the team", with the usual confirmation; the last admin still cannot leave. An admin sees "Manage the team", a link to the Team tab. Invitations received are answered on the plan page, above the card, and the invitation email of someone with an account leads there.
- **The Team tab for admins only.** The layout shows the tab to someone whose team role is `admin`. `/settings/team` sends everyone else to `/settings/plan`: with `?team` when they have no team and no invitation (the pricing page's "Try it free" lands there), without it otherwise. An admin who leaves from the tab goes to the plan page.
- **Self-hosted** keeps its rules ([decision 0029](0029-team-plan-choices.md)): the plan card says the installation has no limits and offers "Create a team" in a window to those `TEAM_CREATION` allows; the others read who creates teams, with nothing to open. No trial and no checkout.
- **Billing stays simulated.**

## Consequences

- Members no longer see the list of the other members, which lives on the Team tab (assumption: the PM's description of a member's view names the team and leaving only). `listMembers` still answers members, so the list can come back in the plan card.
- Links that still go to `/settings/team` (the pricing and teams pages, sign-in's `next`, the team emails of flow F that reach members) keep working through the redirect.
- The e2e tests reach the trial through the plan page (`startTeamTrial` in `tests/e2e/helpers/flows.ts`); `tests/e2e/plan-and-team.e2e.ts` covers the card, the window, the page without JavaScript, the tab for admins only, a member leaving, and axe at 390 and 1440 px.

## Alternatives considered

- **A page of its own for the team offer** (`/settings/plan/team`). The `?team` state of the plan page shows the same content in its place and needs no second route.
- **Opening the window automatically on `?team` when JavaScript runs.** The offer on the page works for everyone and is what the pricing page's link leads to; a window that opens by itself on arrival would take the focus from the page.
- **Keeping a read-only Team tab for members.** The PM asked for the tab only for people who administer a team.
