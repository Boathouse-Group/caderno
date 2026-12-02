---
date: 2026-12-02
origin: engineering (issue 101, 2026-12-02)
status: accepted
---

# 0152 The app runs more than one process

Follows [decision 0111](0111-migrations-run-with-a-lock-timeout.md), [decision 0138](0138-notes-are-parsed-in-a-worker-too.md) and [decision 0023](0023-settings-file-and-restart.md).

## Context

The hosted service is to run two app replicas behind one Service, so that a restart or a lost pod does not stop it ([#101](https://github.com/Boathouse-Group/caderno/issues/101)). The MCP endpoint, the request limits, the auth state and the turns of note writes already hold across processes, since they live in PostgreSQL. Five places assumed one process, and each was checked in the code:

1. **Migrations at start.** Drizzle's migrator reads the last applied migration outside its transaction. Two processes that start together both read the same pending migrations; the second then waits for the first one's table lock and either gives up after the 5 s lock timeout or applies a migration a second time (`column already exists`). A test with two runs at once showed one of them failing.
2. **The email language.** `hooks.server.ts` kept the last language it stored per person in a process-wide `Map` and wrote the database only when the cookie differed from it. A change back to a language this process had stored before, after another process stored a different one, never reached the database. The map also grew without a bound.
3. **The background parse after the tick.** The tick runs under its advisory lock, but the `note metadata` step runs after the tick's commit, outside that lock, guarded only per process. Two processes could parse the same pending note at once, and one cut parse then counted as two tries ([decision 0142](0142-turns-between-people-and-bounded-parse-work.md)), so a note reached its limit of tries early.
4. **The settings file and the auth secret.** `scripts/start.ts` generates `BETTER_AUTH_SECRET` into the settings file when the environment has none, so processes without a shared, already written file each run with a secret of their own, and a session or a sign-in code made by one fails on the other. A save of the instance settings writes one process's file and restarts that process only. The app cannot know how many replicas the platform runs.
5. **The address proof.** A changed public address is saved only with the `BOOT_ID` of the process that saves it. The proof is asked for only when the address in the form differs from the running one; a pinned `ORIGIN` puts the running value back into the form, so it never needs one.

## Decision

- **Migrations take turns.** `runMigrations` takes the session advisory lock `7100404` on its own connection before the migrator starts, and the 5 s `lock_timeout` of decision 0111 stays on for the migrations. It tries the lock first. A process that finds it taken logs that it waits for another process's migrations, waits at most 2 minutes (under a `lock_timeout` of that length for the wait only), then finds nothing pending. After the 2 minutes it fails its start with a message that says so, and the platform restarts it, so the wait shows. The connection is never retired between taking the lock and the end of the migrations (`max_lifetime` off), and it asks the server for TCP keepalives, so a process that died frees the lock within about a minute. The lock ends with the connection.
- **Migrations stay compatible for one release.** During a rolling update the old process serves on the new schema, so a release's migrations must leave the previous release working. A change that cannot (a dropped or renamed column the previous release reads) is split over two releases. The release notes say whether the previous release runs on the new schema ([self-hosting](../features/self-hosting.md)).
- **The email language has no cache.** `setEmailLocale` reads the stored language and writes only when it differs, on every request that carries the language cookie. Nothing stays in the process.
- **One background pass in all processes.** The `note metadata` step runs under the session advisory lock (`7100405`, 0), taken with `pg_try_advisory_lock` on the process lock's connection (`withReparseLock` in `reparse.ts`, below), and let go of with the pass. That connection is dedicated and idle for the life of the process, so a tick opens no connection, and a pass that runs for minutes takes nothing from the lock pool that Stripe's waits use: the pass itself queries on the normal pool. A process whose tick comes while another process's pass runs skips its pass, and so does one whose process lock connection is lost and not yet taken again; the next tick tries again.
- **More than one app process needs its settings in the environment.** Every process gets the same `BETTER_AUTH_SECRET` and every setting from the environment, and no settings volume. The Helm chart and the Compose file stay at one process and do not support more as shipped: more needs manifests of your own or an override. The setup wizard of such an install runs with one process; after it, the install scales up.
- **Where the app can tell, it refuses.** Every app process holds a shared session advisory lock (`7100406` and a number derived from its auth secret with HKDF, never the secret) on a connection of its own for as long as it runs, taken after the earlier processes' starts under (`7100406`, 0) and before the migrations, so a process that is refused migrates nothing. The connection asks the server for TCP keepalives and sets a `statement_timeout` of 5 s, so a check on a half-open connection after a failover cannot hang until TCP gives up. A timer (every 30 s, `unref`ed, one per process) checks that the process still holds its lock and takes it again if postgres.js opened a new connection after a break; `otherProcessRuns` makes the same check before it counts other processes. A check that fails, a timeout among them, leaves the lock marked lost until the next check succeeds. The connection and the timer are kept on `globalThis`, so a reload of the module in development leaks neither, and the shutdown clears the timer. Two refusals follow:
  - A process whose auth secret comes from the settings file (`scripts/start.ts` passes `AUTH_SECRET_FROM_FILE=on`) does not start when another process on the database holds the lock with another secret. A secret from the environment always starts, so an operator can change it with a rolling update.
  - A save of the instance settings (the wizard or the Admin tab) is refused while another process holds the lock, with a message that says to set the settings in the environment of each process. Nothing is written.
- **The address proof stays as it is.** An install with more than one process pins `ORIGIN`, which needs no proof, and a save there is refused before the proof matters.

## Consequences

- Each process opens one more database connection for its lifetime, the process lock, which also carries the lock of the background pass; a tick and a pass open no other. The migrations used one such connection already, while they run. A connection that breaks loses the process lock, which the process takes again at its next check, within about 30 s; the database keeps the lock of a process that died until its keepalive probes find the connection gone, about a minute: until then a save of the settings is refused, and a process with another file secret does not start. A process with the same secret always starts.
- A Compose or Helm install with one process works as before: the old process has ended before the new one starts, and a stale lock carries the same secret.
- A restored database whose settings file is lost still starts with a new secret, with the consequences in [self-hosting](../features/self-hosting.md).
- The background pass runs in one process at a time, so its turns between owners rotate per process, and two processes may each start from their own place ([decision 0142](0142-turns-between-people-and-bounded-parse-work.md)).
- The email language costs one indexed read on each signed-in request that carries the language cookie.
- Planned: the hosted service will run two replicas once this release is deployed, with anti-affinity, so they sit on two nodes, a PodDisruptionBudget and a rolling update. Its manifests live outside this repository and are prepared, not applied yet ([hosted service](../operations/hosted-service.md)).
- **The limit of two replicas there.** Two replicas will give deploys without downtime and survive the loss or drain of one node. They will not protect against a failure of the site or of the hardware both nodes depend on, which the encrypted off-site backup copy covers.

## Alternatives considered

- **Migrations in a separate job before the rollout.** Every install relies on an upgrade being a restart ([decision 0111](0111-migrations-run-with-a-lock-timeout.md)).
- **Waiting for the migration lock under the lock timeout.** A second process would fail its start whenever the first one's migrations take more than 5 s, and the platform would retry it.
- **Waiting for the migration lock with no bound.** A process whose peer hangs would wait for ever, with nothing in its log.
- **Writing the language on every request without reading it first.** A write per request, and an upsert that finds the row locks it even when it changes nothing.
- **Settings in the database, read at runtime.** Every reader of `ORIGIN`, the SMTP transport and the brand would change ([decision 0023](0023-settings-file-and-restart.md)).
- **Refusing a generated secret beside any existing data.** A single install restored without its settings file would stop starting.
- **The address proof from a value stored in the database.** It would serve only an install that runs several processes with an unpinned address, which this decision refuses anyway.
