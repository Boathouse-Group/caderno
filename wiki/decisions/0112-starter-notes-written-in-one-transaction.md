---
date: 2026-11-29
origin: engineering (issue #44, 2026-11-29)
status: accepted
---

# 0112 Starter notes written in one transaction

## Context

The Demo folder ([decision 0107](0107-a-demo-folder-for-every-new-account.md)) is written in Better Auth's `user.create.after` hook, inside the sign-up request: the code, the link or the provider's callback. It was written by `writeNote`, one note at a time, each in its own transaction with the existence check, the storage check, the folders, the insert and a version. The issue asked to measure what that adds to the sign-up before changing anything, and to keep the folder complete on the first page after sign-up ([#44](https://github.com/Boathouse-Group/caderno/issues/44)).

**Method.** `scripts/demo-signup-timing.spec.ts`, skipped in the suite and run alone with `MEASURE_DEMO=1`, against the test database on the development PostgreSQL. It times, after five warm-up runs, 60 runs each of: `createDemoFolder` for a new account; a whole sign-up by code (`auth.api.signInEmailOTP`, which creates the account and the session and runs the hook) with the Demo; and the same sign-up without it, the two interleaved so drift falls on both. Each is run with the test plans (no storage cap) and again with a storage cap on every plan, as on the hosted service. It counts the statements sent to PostgreSQL and times the parse of the seven notes alone and a `select 1`. The sign-up runs in-process: the HTTP layer and the SMTP send of the welcome email (A1, mocked in tests) are the same with or without the Demo and are not in these numbers.

**Network distance.** The development PostgreSQL runs on the same node as the dev container: a `select 1` takes 0.2 ms at the median (p10 0.1, p90 0.3). On the hosted service the app and the database are pods in one cluster, which may sit on different nodes, so a round trip there is likely the same or longer; it was not measured from here. The cost that grows with distance is the number of statements.

**Before**, in milliseconds, median (p10 to p90), n = 60 each:

|                          | No storage cap                         | Storage cap on                         |
| ------------------------ | -------------------------------------- | -------------------------------------- |
| `createDemoFolder` alone | 81.1 (78.8 to 86.2), 75 statements     | 86.6 (84.0 to 93.4), 103 statements    |
| Sign-up with the Demo    | 121.0 (117.8 to 126.8), 100 statements | 126.0 (123.5 to 130.7), 128 statements |
| Sign-up without the Demo | 45.6 (44.6 to 47.4), 21 statements     | 45.3 (44.5 to 46.7), 21 statements     |

The Demo was almost two thirds of the sign-up's time. The parse of its seven notes takes 12.6 ms (12.2 to 14.3); the rest was the database work and the round trips of 75 to 103 statements, so every extra 0.1 ms of round trip on the hosted service adds 8 to 10 ms.

## Decision

- **One transaction for starter notes.** `createTemplateNotes(userId, notes, { demo })` in `src/lib/server/notes/service.ts` writes the notes of the Demo folder and of a starter vault ([onboarding](../features/onboarding.md)) on the site in one transaction: one select of the paths already taken (locked, as `writeNote` locks the existing note), one storage check, one insert of the folders, one insert of the notes and one of their versions. `createDemoFolder` and `applyTemplate` call it in place of a loop over `writeNote`.
- **The rules of `writeNote` for a new template note hold.** Each note is parsed (front matter, tags, links), checked against the size limit, created at version 1 with its `create` version and the team audit record, flagged `is_template` (and `is_demo` for the Demo), and never counted toward the note limit. A path that has a note keeps it, as the conflict of `expectedVersion: 0` did, and a note created at the same moment by another request is skipped (`on conflict do nothing`). The storage cap stops at the first note that does not fit and keeps those before it, by the same rule as `assertCanStore` (`fitsStorage` in `plans.ts`). The plan emails are checked once after the commit.
- **The order stays.** The notes get creation times one millisecond apart in their order, from the transaction's `now()`, so the welcome note still leads the recent notes and the MOC follows it.
- **Still in the hook.** The folder is still written inside the sign-up request, after `markDemoCreated` and before the redirect, so it is complete on the first page.

**After**, same method:

|                          | No storage cap                     | Storage cap on                     |
| ------------------------ | ---------------------------------- | ---------------------------------- |
| `createDemoFolder` alone | 37.2 (36.2 to 40.4), 8 statements  | 37.8 (36.9 to 40.1), 12 statements |
| Sign-up with the Demo    | 77.9 (75.8 to 83.4), 33 statements | 77.8 (75.8 to 82.0), 37 statements |
| Sign-up without the Demo | 46.3 (45.5 to 48.4), 21 statements | 45.8 (44.8 to 48.1), 21 statements |

The Demo goes from about 80 ms to about 37 ms, of which 12.6 ms is the parse, and from 75 to 103 statements to 8 to 12, so the hosted service's round trip barely changes it.

## Consequences

- A sign-up by code takes about 78 ms in-process instead of 121 to 126 ms; the link and the provider's callback run the same hook.
- Applying a starter vault runs in one transaction too, with the same result for the person.
- `ensureFolders` takes several note paths, and `recordVersion` shares a multi-row `recordVersions`.
- The welcome email A1 is still sent through SMTP inside the sign-up request. It is not in these numbers and is the same with or without the Demo.

## Alternatives considered

- **Changing nothing.** About 80 ms once per account, but almost two thirds of the in-process sign-up, and it grows with each statement's round trip on the hosted service. Rejected: the change is small and keeps every rule.
- **Moving the Demo to the background.** The sign-up would not wait for it, but the first page could load before the folder exists, against the issue's second criterion. Rejected.
- **One transaction around the loop of `writeNote`.** Fewer commits but the same per-note statements (the folder flags, the plan and the stored bytes for each note). Rejected for the bulk path.
