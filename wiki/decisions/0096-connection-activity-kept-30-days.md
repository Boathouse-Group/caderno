---
date: 2026-11-28
origin: product (owner decision 2026-11-28)
status: accepted
---

# 0096 A connection's activity kept for 30 days

## Context

The activity view (`/settings/activity`) shows, per connection, the reads and changes of the last 30 days and the person's edits of its access in the same period. The rows behind it, the daily counts in `connection_usage` and the access changes in `connection_change` ([decision 0095](0095-editing-a-connection-in-place.md)), were never deleted while the connection existed, so they outlived the only page that reads them.

## Decision

The email tick's `retention` step ([decision 0076](0076-expired-personal-data-deleted-by-the-tick.md), `pruneExpired` in `src/lib/server/retention.ts`) also deletes:

- every `connection_usage` row whose `day` is before the first day the activity view sums;
- every `connection_change` row created more than 30 days ago.

The period is `ACTIVITY_DAYS` in `src/lib/server/notes/history.ts`, the same constant the activity view reads, so the view and the deletion cannot drift apart. Like the rest of the step, it runs in every tick and never in the development tool's tick for one person.

## Consequences

- The activity view shows the same as before: it never read older rows.
- A connection's history older than 30 days is gone; the note versions it wrote stay, with their own rules ([versions and activity](../features/versions-and-activity.md)).
- Lengthening the activity view lengthens what is kept, in one place.

## Alternatives considered

- **Keep the rows for as long as the connection exists.** Keeps data no page shows. Rejected.
- **A period of its own for each table.** Two numbers for one view. Rejected.
