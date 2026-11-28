---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0017 One unified/remark markdown pipeline for server and reader

## Context

The server must understand notes structurally: headings for section reads and edits, wikilinks for backlinks and `move_note`, tags and front matter for metadata. The reader must render the same markdown safely. Two different parsers would disagree on edge cases.

## Decision

Use the unified/remark pipeline in both places. On the server the same parser extracts headings, wikilinks, tags and front matter. In the reader it renders sanitised HTML. Mermaid is rendered client-side ([visuals](../features/visuals.md)). CodeMirror 6 is the editor.

## Consequences

- Section addressing, backlinks and rendering agree because they share one parser ([notes and folders](../features/notes-and-folders.md)).
- Sanitisation happens in the pipeline before any HTML reaches the browser.
- Plugins for wikilinks and tags are ours to maintain.

## Alternatives considered

- **Regex extraction on the server and a separate renderer in the reader.** Two sources of truth that drift. Rejected.
