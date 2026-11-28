---
date: 2026-11-25
origin: product (planning session 2026-11-25)
status: accepted
---

# 0002 Own storage, Obsidian only as inspiration

## Context

The idea grew out of working with an Obsidian vault through an MCP connector. A vault is a folder of markdown files, and syncing tools such as CouchDB with LiveSync exist around it. The product needs permissions per folder, per-connection scopes and shared folders, which a plain folder of files cannot express. An existing open-source project called Basic Memory offers a similar notebook for assistants.

## Decision

The product has its own storage with permissions per folder. Obsidian was inspiration for the note format (markdown, front matter, wikilinks) and nothing more. The product uses no Obsidian code, no CouchDB and no LiveSync. It does not use code from Basic Memory, a competing project under a third-party AGPL license.

The concrete store is chosen in [decision 0012](0012-postgresql-only-store.md).

## Consequences

- The note format stays compatible with Obsidian-style markdown, which keeps [export and import](../features/export-import.md) simple.
- The product owns the full path from permission model to tool results ([notes and folders](../features/notes-and-folders.md)).
- No sync layer exists to maintain.

## Alternatives considered

- **Obsidian vault as the store, with a sync layer.** Hard to give per-folder permissions to many users. Rejected.
- **CouchDB with LiveSync.** Replication filtering per folder is awkward. Rejected.
- **Building on Basic Memory.** A competitor's code under third-party AGPL terms. Rejected.
