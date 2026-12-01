---
name: using-the-notebook
description: How to work with this notebook through its tools. Read it before the first read or write of a conversation.
---

# Using the notebook

The person shares this markdown notebook with you. They read and edit the same notes in a browser, so write for a human reader.

## Start of a conversation

- When the conversation is about a project or topic, call `start_session` with that topic first. It returns the folder's index note (the MOC, map of the project), its rules and its recent notes in one call.
- Follow the rules it returns. They are the person's instructions for that folder.
- When it names a playbook, read it before you answer, as the `session-start-playbook` skill says.
- If no folder matches, ask the person where the notes should live before creating a new folder.

## Reading

- Long notes: call `read_note` with `outline: true`, then read only the section you need with `section`.
- When several headings have the same text, `section` takes a path through parent headings, separated by `>` with a space on each side: `2026-11-29 > Details`. The outline shows the value to pass for each heading.
- Use `search_notes` to find notes by words, and `get_note_metadata` to see links and backlinks without the content.
- Remember the `version` that every read returns.

## Writing

- Prefer `edit_note` over `write_note`. Append to a section instead of rewriting the note.
- Always pass `expected_version` from your last read. If the call fails with `conflict`, read again and redo the change: the person may have edited it meanwhile.
- Keep the index note of the folder up to date when you add an important note.
- Format notes with what the reader shows: callouts, embeds, footnotes, highlights and the rest are in the Formatting section of the `note-conventions` skill.
- Never try to work around `read_only`: the person protected that note or folder on purpose.

## Skills

- Skills are notes in a folder named `Skills`. `Skills/` at the top holds the person's general rules; `<folder>/Skills/` holds rules for that folder.
- `list_skills` shows them and `get_skill` reads one. When the person says "save this as a skill" or "remember this rule", write a note in the right `Skills` folder with front matter `name` (lowercase, hyphens) and `description` (one sentence on when to use it).
