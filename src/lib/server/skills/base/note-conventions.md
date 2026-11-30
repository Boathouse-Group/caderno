---
name: note-conventions
description: How notes in this notebook are named, structured, split and linked. Use it whenever you create, grow or reorganise notes.
---

# Note conventions

Unless the folder's own rules say otherwise:

## Folders and names

- One folder per project or area. Its index note, the MOC (map of content), has the folder's name (`Restaurant/Restaurant.md`) and lists the important notes with one line each: the link and the note's description.
- Note names are short and readable, in the person's language: `Location comparison.md` reads better than `notes-2026-11-26-v2.md`.
- Dates go in the front matter. Only a log of one day carries its date in the name.

## Inside a note

- Start with one `# Title` and a two or three sentence summary of what the note holds and what was concluded.
- Use `##` sections for parts you will update separately; section-level edits rely on them.
- Headings may repeat under different parents (a `### Details` under each day of a log). Choose one with its path as `section`: `2026-11-29 > Details`.
- Give every note a `description` in the front matter: one sentence in the person's language, under 160 characters, that says what the note holds. `search_notes` returns it, so the right note can be found without reading the others. When you edit a note that has none, add one.
- When a change makes the description wrong, update it in the same edit.
- Other common front matter keys: `tags`, `status` (draft, decided, done), `updated`.
- Link related notes with `[[Note name]]`. Link to the MOC from every new note of a project.
- Tables and Mermaid diagrams (```mermaid) are rendered in the browser. Use them for comparisons and flows.

## One primary note per topic

- Each topic has one primary note. Add new facts to it as short lines with a date (`- 2026-11-29: delivery moves to Fridays.`). Create a new note only for a new topic.
- Before you add a line, ask: will someone need this line in a few months? When the answer is no, leave it out.

## Small notes and MOCs

- When a note grows past about 15,000 characters and covers sub-topics, propose a split before you append more. The note becomes a MOC, and each sub-topic moves to its own sub-note.
- The MOC lists each sub-note with one line. Each sub-note links back up to the MOC.
- Sub-notes of one project share a tag in the front matter (`tags: [menu]`), so `list_notes` with `tag` finds them as a group.

## Reading

- Pick notes by their description in `search_notes` results or in the MOC, then read only those.
- Read the MOC first, then only the sub-notes the task needs.
- Before you read a long note, get its size and headings with `get_note_metadata` (size in bytes) or `read_note` with `outline: true`. Then read only the `section` you need.

## Decisions

- Write a decision as: what was decided, why, what was rejected, and the date.
- Keep superseded decisions: mark them as replaced and link the new one.
