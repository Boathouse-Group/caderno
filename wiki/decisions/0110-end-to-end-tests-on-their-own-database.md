---
date: 2026-11-29
origin: engineering (2026-11-29)
status: accepted
---

# 0110 End-to-end tests on their own database

The databases have the names of [decision 0155](0155-the-development-names-are-caderno.md) on this page since 2026-12-12. The decision is the same.

## Context

Locally the end-to-end suite drove the running dev server on port 5190 and its database, `caderno_dev`, and the second app it starts for sign-in with a provider used the same database. The run therefore changed the developer's data, and two workarounds tried to undo it: the global setup set aside the sign-ups saved in the Admin tab and put them back at the end, and the teardown deleted the test accounts by address pattern. Both depended on the run reaching its end, and the tests also depended on the dev server's configuration (its plans file, its rate limits) ([#39](https://github.com/Boathouse-Group/caderno/issues/39)).

## Decision

The suite starts both of its apps itself, on the database `caderno_e2e`, on local runs and in CI:

- The database URL is the development `DATABASE_URL` with the database name replaced by `caderno_e2e` (`tests/e2e/helpers/database.ts`), so it needs no new setting or secret.
- The first app's command empties and migrates that database before the app starts (`tests/e2e/helpers/reset-database.ts`), and creates it when the server has none. Playwright starts its web servers before the global setup, so the reset cannot live there. It refuses any database whose name does not end in `_e2e`, as the Vitest setup refuses one that does not end in `_test`, through the same function (`tests/setup/database.ts`).
- The main app runs on port 5192 with `config/plans.e2e.json` and its own dependency cache, beside the dev server on 5190, which the suite no longer reaches. The providers app stays on 5191. Neither app is reused from an earlier run, so every run starts on an empty database.

## Consequences

- A run, finished or interrupted, never writes to `caderno_dev`. The global setup, the saved sign-ups' copy and the deletion of test accounts by pattern are gone, with their unit test. The data of the last run stays in `caderno_e2e` until the next run, for looking into a failure.
- The dev server keeps running during a run, and the run no longer needs `PLANS_CONFIG` in the environment.
- `E2E_BASE_URL` and `E2E_PROVIDERS_URL` are gone, and with them the way to point the tests at the dev server.
- An app left over from a run killed without a chance to stop its servers holds its port, and the next run stops with a port in use until that process ends.

## Alternatives considered

- A schema of its own inside `caderno_dev`. The app and the migrations use the `public` and `drizzle` schemas by name, and the suite would still connect to the development database.
- The reset in Playwright's global setup. It runs after the web servers have started and migrated, under apps that hold connections to the old tables.
- Keeping the dev server as the main app and pointing only the tests' SQL elsewhere. The app writes most of the data, so the dev data would still change.
