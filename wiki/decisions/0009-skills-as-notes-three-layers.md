---
date: 2026-11-25
origin: product (planning session 2026-11-25)
status: accepted
---

# 0009 Skills as notes with three delivery layers

## Context

Assistants work better with instructions for recurring kinds of work. MCP clients differ in how they discover such instructions, and a Skills over MCP extension (SEP-2640) exists for clients that support it.

## Decision

A skill is a note in a reserved folder, editable in the web app and by the assistant. There are base skills from the product, user skills and per-folder skills. Per-folder skills travel with a shared folder and become active for the recipient only after acceptance. Skills reach the client through three layers: the connector instructions (with an index), the tools `list_skills` and `get_skill`, and the Skills over MCP extension (`io.modelcontextprotocol/skills`).

## Consequences

- No new content type or editor is needed ([skills](../features/skills.md)).
- Every client gets skills through at least one layer.
- Skills obey the same scope and sharing rules as notes ([folder sharing](../features/folder-sharing.md)).

## Alternatives considered

- **A dedicated skills store and editor.** More surface to build and maintain. Rejected.
- **Only one delivery layer.** Leaves some clients without skills. Rejected.
