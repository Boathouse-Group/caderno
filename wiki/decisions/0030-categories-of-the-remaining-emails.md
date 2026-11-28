---
date: 2026-11-26
origin: engineering (2026-11-26), to be reviewed by the PM
status: accepted
---

# 0030 Categories and timing of flows B, D, E, F and H

## Context

The third milestone builds the remaining lifecycle emails ([emails](../features/emails.md)). The brief settles some categories: payments, limits, invitations and security are transactional; tips, the weekly summary, news and re-activation are marketing. It leaves the rest of the team trial open, and it does not say what happens when the scheduler sends late or what "the last marketing email" means for E3. The instruction for open cases was to pick the conservative category, marketing, and list it.

## Decision

- **Settled by the brief.** B1 (weekly summary), D8 and D9 (win-back), E1 to E3 (inactivity) and H1 (news) are marketing. D1 to D7 (renewal, failed payment, the move to the free plan, cancellation) are transactional.
- **Read from the brief.** F1 (pending invitations) is about invitations, and F23, F28 and F30 (the trial is ending or ended, the space becomes read-only) are about limits and payments: all transactional.
- **Chosen conservatively, for the PM to review.** F0 (three steps on day 0), F3 (team skill guide), F7 (human contact), F14 (usage summary) and F37 (the last one) are marketing. F0 could follow [decision 0022](0022-first-steps-emails-are-service.md), where the first steps of flow A are service messages.
- **News uses the marketing consent.** The sign-up box already reads "tips and news". The versions and security list (H2) has its own opt-in in the email preferences, off by default, with its own unsubscribe link (`?list=releases`), so a person can get security notices without tips.
- **Who gets the team emails.** Admins get the emails that ask for an action only admins can take (F0, F1, F3, F7, F14, F23, F28, F37). Every member gets F30, because the end of the trial changes their own access. F1 goes to admins, never to invitees, so nobody without an account gets more than the one invitation email.
- **No stale bursts.** A timed email of flows D, E and F goes at most 48 hours after it is due; later it is skipped. The weekly summary goes on Monday between 08:30 and 20:30 Lisbon time. The changes themselves (the move to the free plan on day 14, the end of a cancelled or paused period) always happen, whatever the delay.
- **E3 is the last of its episode.** After E3 no inactivity email goes until the assistant is active again; a later quiet spell starts the sequence again.

## Consequences

- Without the marketing consent, an admin of a trial gets only F1, F23, F28 and F30.
- Every category and delay can still be changed per installation through `EMAIL_FLOWS_CONFIG`.

## Alternatives considered

- **F1 to the invitees**, as a reminder: more direct, but it emails addresses that never signed up a second time.
- **All of flow F transactional**: every admin would get the whole trial sequence, including sales contact, without consent.
- **Sending every overdue email**: a scheduler that was down, or the first deploy, would send many stale emails at once.
