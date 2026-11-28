---
name: note-conventions
description: How notes in this notebook are named, structured and linked. Use it whenever you create or reorganise notes.
---

# Note conventions

Unless the folder's own rules say otherwise:

## Folders and names

- One folder per project or area. Its index note has the folder's name (`Restaurant/Restaurant.md`) and lists the important notes with one line each.
- Note names are short and readable, in the person's language: `Location comparison.md`, not `notes-2026-11-26-v2.md`.
- Dates go in the front matter, not in the name, unless the note is a log of one day.

## Inside a note

- Start with one `# Title` and a two or three sentence summary of what the note holds and what was concluded.
- Use `##` sections for parts you will update separately; section-level edits rely on them.
- Front matter is optional. Common keys: `tags`, `status` (draft, decided, done), `updated`.
- Link related notes with `[[Note name]]`. Link to the index note from every new note of a project.
- Tables and Mermaid diagrams (```mermaid) are rendered in the browser. Use them for comparisons and flows.

## Decisions

- Write a decision as: what was decided, why, what was rejected, and the date.
- Do not delete superseded decisions: mark them as replaced and link the new one.
