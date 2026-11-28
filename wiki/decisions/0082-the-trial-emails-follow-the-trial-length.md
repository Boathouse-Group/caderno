---
date: 2026-11-28
origin: engineering (2026-11-28)
status: accepted
---

# 0082 The trial emails follow the trial's length

## Context

The trial's length became configuration (`teams.trial.days`, [decision 0079](0079-team-numbers-in-configuration.md)), but the delays of flow F stayed fixed hours: F7 and F14 at 168 and 336 hours after the start, F23 and F28 at 168 and 48 hours before the end. With a 14-day trial F14 fell due exactly at the end and was skipped for good, and F7 and F23 arrived together.

## Decision

- The delays of flow F (the defaults, or the ones in `EMAIL_FLOWS_CONFIG`) are written for a 30-day trial. For a trial of any length the ones inside it, F0 to F14 from the start and F23 and F28 back from the end, are multiplied by `min(1, length / 30 days)`, where the length is `trial_ends_at - trial_started_at` of the team's row (`trialDue` in `src/lib/server/emails/team-trial.ts`). From 30 days up nothing changes. Below it every email keeps its order and falls before the end, since the largest start delay plus the largest end delay is shorter than the trial at every scale. F30 and F37 count on from the end and are never scaled.
- F23's subject and title state the days left, `{days}`: the delay of F23 in whole days, at least one. At 30 days or more it is 7, as before.
- Longer trials keep the same days: F7 and F14 on days 7 and 14, F23 and F28 7 and 2 days before the end, with a longer gap in the middle.

## Consequences

- The sentences that name a length with a word (F7 "one week into its trial", F14 "Two weeks of the team", F28 "In two days", F37 "A week has passed") stay true from 30 days up. In a shorter trial the first three are earlier than they say; new wording for that is for the owner to approve, and until then they keep the text as written.
- A "1 days left" in F23 is possible below about 10 days of trial; the plural needs the same approval.
- Decision 0079's line about the delays is corrected in place.

## Alternatives considered

- **Fixed offsets, skipping what does not fit.** Rejected: an email would be lost for a trial the operator configured.
- **Scale up for longer trials too.** Rejected: the texts name a week and two weeks.
- **Only the end-based emails fixed and the start-based ones squeezed in front of them.** More branches for the same result at the edges. Rejected for one proportion.
