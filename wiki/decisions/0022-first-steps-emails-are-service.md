---
date: 2026-11-26
origin: PM, to be reviewed by the owner (third-milestone brief)
status: accepted
---

# 0022 The first-steps emails are service messages

## Context

Flow A (see [emails](../features/emails.md)) has nine emails after sign-up. Until now all of them counted as marketing, so a person who did not tick the consent box at sign-up received none of them, not even the welcome email with the connector address. The PM was asked where the line between service and marketing should fall.

## Decision

A1 to A4 are service (transactional) messages: the welcome with the connector address, the reminder to connect an assistant, the offer of help, and the nudge after the first connection without a note. They go to everyone, with no unsubscribe link.

A5 to A9 are marketing: they need the sign-up consent and carry an unsubscribe link.

## Consequences

- A new person always learns how to connect an assistant, which is what the product needs to work.
- The four service emails stop as soon as the step they ask for is done, so they never turn into a newsletter.
- The categories are the defaults in `src/lib/server/emails/flows.ts`; `EMAIL_FLOWS_CONFIG` can still override any of them per installation.
- The owner reviews this decision before launch, together with the privacy policy, which describes which emails need consent.

## Alternatives considered

- **All of flow A as marketing** (the previous default): respects the strictest reading of consent, but leaves most new people without the instructions to connect.
- **All of flow A as service**: also sends the later tips and the re-activation emails without consent, which goes beyond the service the person asked for.
