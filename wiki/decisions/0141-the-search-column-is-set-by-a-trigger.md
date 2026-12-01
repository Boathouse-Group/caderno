---
date: 2026-12-01
origin: engineering (2026-12-01)
status: accepted
---

# 0141 The search column is set by a trigger

## Context

`note.search` was a stored generated column, `to_tsvector('simple', coalesce(path, '') || ' ' || coalesce(content, ''))`, with the GIN index `note_search_idx`. Its value now comes from `searchText` (`src/lib/server/db/search-text.ts`), the same text that the search excerpt gives to `ts_headline`.

PostgreSQL 16 cannot change the expression of a generated column (`ALTER COLUMN ... SET EXPRESSION` arrives in PostgreSQL 17, and rewrites the table there too). Dropping the column and adding it again with the new expression rewrites the whole table and builds the index again, under an `ACCESS EXCLUSIVE` lock on `note` that lasts until the migrations' transaction commits: no note can be read or written meanwhile, for a time that grows with the table. On the development server, with 53 MB of note text, that blocked every read and write of notes for 52 s.

The release goes to the hosted service, where blocking note reads and writes for more than about 1 second is not acceptable, whatever the size of the table. Migrations run when the app starts, all pending ones in one transaction, on a connection with a 5 s `lock_timeout` ([decision 0111](0111-migrations-run-with-a-lock-timeout.md)), so `CREATE INDEX CONCURRENTLY` cannot run in a migration. During a rolling update the previous release keeps serving: it inserts and updates notes without naming `search`, and reads `search` in its search query. An operator may also roll back to the previous image after the migration.

## Decision

- **`search` is a plain `tsvector` column**, set by the trigger `note_search_set`, `BEFORE INSERT OR UPDATE OF path, content, search`, to `to_tsvector('simple', searchText(path || ' ' || content))`, whatever value the write gives it. As with the generated column it replaces, an update that sets none of those three columns (a version, tags, the recycle bin) leaves the value as it is and adds nothing to the index.
- **Migration `0023_search_text.sql`** creates the trigger's function, runs `ALTER TABLE note ALTER COLUMN search DROP EXPRESSION`, and creates the trigger. `DROP EXPRESSION` changes the catalogue only: it keeps every stored value and the index, and reads no row.
- **Locks, from the PostgreSQL 16 documentation.** `CREATE FUNCTION` takes no lock on `note`. `ALTER TABLE ... DROP EXPRESSION` takes `ACCESS EXCLUSIVE`, which waits for every open transaction that uses `note` and makes every later query on it wait. `CREATE TRIGGER` takes `SHARE ROW EXCLUSIVE`, already covered. The lock lasts from the `ALTER` to the commit: about 50 to 100 ms on the development server, the same for 8,000 and 25,000 notes.
- **A 1 s lock wait.** The migration sets `lock_timeout` to 1 s for its own statements (`SET LOCAL`) and back to the connection's value at its end. When it cannot get its lock in 1 s, because a transaction or a long query on `note` holds one, the start fails and the platform starts again, as decision 0111 describes. Each attempt holds note queries up for at most about 1 s.
- **The expression lives in two places.** The trigger's function in the migration repeats the SQL of `searchText`, which the search excerpt still uses; the comment on `searchText` says so, and `src/lib/server/notes/search.spec.ts` checks that a write stores the value `searchText` gives. A later change of the expression is a new migration with `CREATE OR REPLACE FUNCTION`, which takes no lock on `note`.

## Consequences

- **Existing rows keep the value they had** before the release and get the new expression's value at the next write of their path or text. For ordinary note text the two give the same words; a row where they differ finds or misses some words until that write. The migration runs no backfill. One can run later, in small batches of `update note set search = null where id in (...)`, which takes row locks only.
- **The previous release works on the migrated schema.** Its writes never name `search`, so the trigger sets the new value; its search reads the column and the index as before. After a rollback its migrator finds no pending migration and leaves the trigger in place.
- **Dumps are larger.** A plain column is dumped with its data, so `pg_dump` output of `note` is larger than with a generated column, which a dump leaves out. A review measured about 2.5 times on 40 MB of real markdown (10.5 MB to 26.4 MB in custom format), and a restore copies the values instead of computing them. The nightly dumps of the hosted service and the `pg_dump` backups of a compose install grow by about that factor from 1.2.2.
- **The schema comes only from the migrations.** The trigger exists only because migration 0023 creates it, and `drizzle-kit push` does not create it: a database built that way leaves `search` NULL. The `db:push` script is removed from `package.json`.
- **Measured on the development server** (PostgreSQL 16, limited to half a processor core), with a writer of inserts and updates that never named `search` and a reader of the search query running throughout:

  | Notes (note text)                                  | Migration                                  | `ACCESS EXCLUSIVE` on `note` | Longest write during it |
  | -------------------------------------------------- | ------------------------------------------ | ---------------------------- | ----------------------- |
  | 8,000 (53 MB), three runs                          | 65 to 160 ms                               | about 50 to 75 ms            | 103 ms                  |
  | 25,000 (167 MB)                                    | 114 ms                                     | about 90 ms                  | 130 ms                  |
  | 8,000 and 25,000, a transaction holding a row lock | fails after 1.1 s, applies on the next try | waited 1.0 s, not granted    | 1.0 s                   |
  | 8,000, the previous migration (drop and add)       | 52.5 s                                     | 52.5 s                       | 52.5 s                  |

## Alternatives considered

- **Drop the column and add it again**, generated with the new expression, then `CREATE INDEX`. A table rewrite and an index build under `ACCESS EXCLUSIVE`, for a time that grows with the table (52.5 s above).
- **`ALTER COLUMN ... SET EXPRESSION`.** Not in PostgreSQL 16, and a table rewrite in 17.
- **A new column, filled in batches, indexed with `CREATE INDEX CONCURRENTLY` and swapped in.** Each step needs its own transaction outside the start-up migrations, the previous release reads `search` by name, and its generated column would keep running the old expression until the swap.
- **A trigger on every update.** Every update then wrote the whole `tsvector` again, so no update stayed a HOT update and each one added the note's words to the index.
- **The migrations' 5 s lock wait.** An attempt that waits for its lock could hold note queries up for 5 s.
