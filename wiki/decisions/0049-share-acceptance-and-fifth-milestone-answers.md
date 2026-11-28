---
date: 2026-11-26
origin: PM, to be reviewed by the owner (fifth-milestone brief)
status: accepted
---

# 0049 Shares need acceptance, external images, lapsed teams, seats and sign-in consent

## Context

The end-to-end security review (decisions 0039 to 0048) left two questions for the PM, and earlier rounds left four more: whether shares need acceptance, how blocked external images appear, what a team whose payment lapsed receives, how a change of seats is billed, whether the releases list stops after E3, and how people who sign in with a provider give the marketing consent. The PM answered all of them in the fifth-milestone brief.

## Decision

1. **Shares need acceptance.** A folder shared with someone stays pending under "Shared with me" until the person accepts or declines it. Until then it does not appear in their notebook and never reaches their assistant. The recipient is told by a service email. The sharer sees the state: pending, accepted or declined. After a decline, sharing the same folder with the same person again within 30 days does not notify them again. This replaces the immediate share of [decision 0021](0021-shared-folders-as-mounts.md) for people who already have an account.
2. **External images stay blocked** ([decision 0041](0041-security-headers-and-content-security-policy.md)). Besides the alt text, the reader shows a discreet link that opens the image in another tab, for people who trust its source.
3. **A team whose payment lapsed** gets a service email to its admins when the team space becomes read-only, explaining how to export and how to restore, and a reminder 30 days later. No marketing.
4. **Changing the number of seats** keeps the current billing period, with a proportional adjustment.
5. **The releases and security list** does not stop after E3 (it has its own opt-in).
6. **Sign-in choices stay as built:** a provider sign-up starts without the marketing consent, one provider per instance, and passkeys through an explicit button. People who sign in with a provider can give the marketing consent in their settings.
7. **Two interface fixes:** search excerpts show plain text, without front matter or markdown symbols; on a phone the note's actions are compact, and "New note" and "New folder" never sit above the note.

## Consequences

- Nobody can place a folder, its notes or its skills in someone else's notebook or assistant without that person's yes, which closes the last path for text from others to reach an assistant uninvited.
- Pending shares need a state, an accept and decline flow, a service email and the sharer's view of the state; the 30-day quiet period needs the date of the last decline.
- Seat changes need proportional amounts in the simulated billing.

## Alternatives considered

- **Immediate shares with stricter names** (as built after the security review): less friction, but the recipient still receives content and skills they never asked for.
- **Allowing external images per note or per sharer:** more convenient, but each image request tells its host who read the note.
