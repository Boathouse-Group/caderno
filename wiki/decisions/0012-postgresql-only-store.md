---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0012 PostgreSQL as the only store

## Context

The planning session asked engineering to choose the storage with arguments. The data model is relational: per-folder permissions, shares, connections and versions all relate users, folders and notes. The product also needs full-text search, atomic versions and optimistic concurrency, and it must be easy to self-host ([self-hosting](../features/self-hosting.md)).

## Decision

PostgreSQL 16 or later is the only store, accessed through Drizzle ORM with the postgres.js driver.

- Permissions and shares are relational data, so scope checks are queries.
- Full-text search uses `tsvector` for `search_notes` ([MCP connector](../features/mcp-connector.md)).
- Transactions make versions atomic and implement the expected version on `edit_note`.
- Front matter is stored as `jsonb`.
- Self-hosting needs one service next to the app (docker compose).

## Consequences

- No file layer exists, so there is no bridge between files and database to keep consistent.
- The hosted service and self-hosted instances run the same engine, and tests cover one engine only ([testing](../operations/testing.md)).
- Notes are exported as markdown on demand ([export and import](../features/export-import.md)).
- The schema and migrations live in the repository and follow the wiki ([architecture](../architecture/overview.md)).

## Alternatives considered

- **Files on disk.** No ACLs or transactions, and it brings back the bridge and materialisation problem of the earlier Obsidian-based setup ([decision 0002](0002-own-storage-no-obsidian.md)). Rejected.
- **SQLite.** Simpler self-hosting but weaker for a multi-tenant hosted service, and it would mean testing two engines. Rejected.
- **CouchDB.** Replication filtering per folder is awkward. Rejected.
