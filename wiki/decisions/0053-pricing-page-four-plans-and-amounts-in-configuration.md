---
date: 2026-11-26
origin: product (owner review of the pricing page 2026-11-26) and engineering (2026-11-26)
status: accepted
---

# 0053 The pricing page shows four plans, with amounts from the hosted configuration

Partly superseded on 2026-11-28 by [decision 0079](0079-team-numbers-in-configuration.md): the minimum of seats and the trial come from the `teams` section of `PLANS_CONFIG` instead of `src/lib/teams.ts`, still in one place that the trial, the checkout and the page all read. The rest stands as decided here.

## Context

The pricing page showed the free and personal plans and a Team card that only said "Talk to us", with no price, although the team plan is self-service with a trial and a checkout ([teams](../features/teams.md)). The pricing file held the prices as free text per locale, and a separate `amounts` section with numbers for the team checkout's seat adjustment, so the same price could be written twice and disagree. The owner asked for the team price and trial on the page, a separate card for companies that want to talk to us, and the amounts kept out of the public repository.

## Decision

- **Four plans.** Free and Personal as before; **Team**, self-service, with its price per person per month and per year, the minimum of people, the trial, and a button that starts the trial; **Enterprise**, with no price and a button to the contact form of `/empresas`. Enterprise lists support answered the next business day, an annual contract, early security notices, the choice between the customer's own server (self-hosted) and a dedicated instance we host, and help with the installation. It never mentions an SLA, 24/7 or availability guarantees. The self-hosted sentence stays below the cards.
- **The team trial button.** Signed in, it goes to `/settings/team`, where the trial starts. Signed out, it goes to `/login?next=/settings/team`, and every way of signing in (magic link, the OpenID Connect provider, a passkey) continues there. `next` accepts only the pages listed in `src/lib/server/sign-in/next.ts`, so it cannot send anyone to another site.
- **Amounts in the hosted configuration only.** `PRICING_CONFIG` holds a `currency` (ISO 4217) and, per plan id, `month` and `year` as numbers (for `team`, of one person) and an optional `vatIncluded`. The page formats them for the locale with `Intl.NumberFormat` and says "VAT included" or "VAT not included" only when the file says so. The team checkout reads the seat amount from the same entry, so there is one place for each amount. `config/pricing.example.json` has the structure with placeholder amounts of 0.
- **One source for the team rules.** The minimum of seats, the trial days and the trial seats are not repeated in the pricing file: the page reads them from `src/lib/teams.ts`, the constants the trial and the checkout enforce ([decision 0026](0026-team-space-and-administration.md)). The Team card shows only when `PLANS_CONFIG` has a `teams` section.
- **Without a pricing file** the hosted page shows the plans without amounts and says that prices appear on the hosted service; a self-hosted install says it has no limits, as before.

## Consequences

- The text-per-locale shape of the pricing file and its `amounts` section are gone. A hosted file in the old shape is logged as invalid and the page shows no amounts until it is rewritten in the new shape.
- Changing a price is a change to the hosted file only; changing the minimum of seats or the trial is a code change, as it already was.
- Unit tests that depend on amounts set the pricing explicitly (`setPricingConfigForTests`), so a `PRICING_CONFIG` in the developer's environment does not change their result.

## Alternatives considered

- **Keep the prices as text per locale.** Rejected: the text and the checkout's numbers could disagree, and formatting by hand repeats what `Intl.NumberFormat` already does.
- **Minimum seats and trial days in the pricing or plans file.** Rejected for now: they are product rules the code enforces, and a second copy on the page could promise something the trial does not give.
- **An open `next` parameter on the sign-in page.** Rejected in favour of a short list of allowed pages, which cannot become an open redirect.
