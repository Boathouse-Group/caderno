---
date: 2026-11-25
origin: product (planning session 2026-11-25)
status: accepted
---

# 0006 Keep the existing tool names

## Context

The owner already uses an MCP connector for an Obsidian vault, with tools that his assistants and prompts know. Switching to the new product should not mean relearning them.

## Decision

The new connector keeps the same tool names: `read_note`, `write_note`, `edit_note`, `move_note`, `delete_note`, `list_notes`, `list_folders`, `list_tags` and `get_note_metadata`. New tools are added next to them: `search_notes`, `start_session`, `list_skills` and `get_skill`.

## Consequences

- Existing prompts and habits keep working.
- The new behaviour (reads and edits by section, expected version on `edit_note`, wikilink rewriting on `move_note`) extends the old tools without renaming them ([MCP connector](../features/mcp-connector.md)).
- Tool names are public interface and change only through a new decision.

## Alternatives considered

- **A fresh vocabulary designed for the new product.** Cleaner on paper and costly for every existing user. Rejected.
