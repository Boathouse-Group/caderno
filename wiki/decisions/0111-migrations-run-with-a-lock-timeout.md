---
date: 2026-11-29
origin: engineering (2026-11-29)
status: accepted
---

# 0111 Migrations run with a lock timeout

## Context

The app applies its migrations when it starts, before it opens its port. During a rolling update the old pod still serves. A migration that needs an exclusive lock for a moment, such as `ALTER TABLE note ADD COLUMN ... DEFAULT false NOT NULL` in `0019_demo_folder.sql`, waited without a limit behind any transaction that held a lock on the table, and PostgreSQL queues every later query on that table behind the waiting migration. One long transaction of the old pod, or the nightly dump, which holds a shared lock on every table while it runs, could stop the whole service on that table for as long as it lasted ([#43](https://github.com/Boathouse-Group/caderno/issues/43)).

Drizzle's migrator (drizzle-orm 0.45) creates its schema and its table outside a transaction, reads the last applied migration, then applies every pending migration in one transaction, all through the client it is given.

## Decision

- `runMigrations` (`src/lib/server/db/index.ts`) gives the migrator a client of its own, with one connection and `lock_timeout` set to **5 s** as a connection parameter, and closes it when the migrations end. The app's pool has no lock timeout, so normal queries keep waiting for their locks as before.
- A statement that waits longer than that for a lock fails with `lock_not_available` (`55P03`). The transaction rolls back, so none of the pending migrations is applied, and `runMigrations` throws an error that says a migration gave up on a lock and that the next start tries again. The `init` hook does not catch it, so the server process ends with code 1 before it opens its port, and the platform starts it again.
- **Why 5 s.** It bounds how long the old pod's queries on that table can be held up by one attempt, a pause people may notice but that stays well inside a request's time. The app's own transactions take milliseconds, so a lock held for 5 s belongs to something long (an import, an account deletion, the dump, an operator's session) that is better waited out with a restart than queued behind. There is no `statement_timeout`: a migration that rewrites a large table may run long once it has its lock.

## Consequences

- A failed start is retried by whatever runs the app: Kubernetes restarts the container with its growing back-off (shown as `CrashLoopBackOff`), and Docker Compose restarts it (`restart: unless-stopped`). During a rolling update the new pod never becomes ready, so the old one keeps serving until a start gets its locks ([hosted service](../operations/hosted-service.md)).
- Each attempt can still hold up the queries on one table for up to 5 s. A lock that never goes away (a session left open in a transaction) keeps the new version from starting until someone ends that session.
- The migrations open one extra database connection at start, for the time they run.
- A connection pooler that refuses unknown startup parameters refuses the migration connection, and the start fails with that error.

## Alternatives considered

- `SET LOCAL lock_timeout` inside the migration transaction. Drizzle's migrator opens that transaction itself and offers no hook into it, and the statements before it would stay without a limit.
- A `SET lock_timeout` on a connection of the app's pool. The setting would stay on that connection and reach the app's normal queries.
- No migrations at start, with a separate job before the rollout. Every install, Compose and Helm included, relies on an upgrade being a restart ([self-hosting](../features/self-hosting.md)).
- A longer timeout, such as 30 s. Every query on the table would wait that long behind each attempt.
