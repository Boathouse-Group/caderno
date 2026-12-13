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

## Formatting

The reader shows Obsidian's markdown. Use a feature only when it helps the reader.

- **Line breaks.** A single newline is a line break. Leave an empty line between paragraphs.
- **Links.** `[[Note]]`, `[[Note|label]]`, a heading `[[Note#Heading]]`, a heading of this note `[[#Heading]]`. To link one paragraph, end it with `^id` (` ^price-2026`) and link `[[Note#^price-2026]]`. Prefer wikilinks to markdown links between notes.
- **Embeds.** `![[Note]]` or `![[Note#Heading]]` shows that text inside this note. Use it to show the current version of a list or decision kept in one place. Do not embed whole long notes: a page shows embeds up to a size limit, and the rest become links.
- **Callouts.** For something the reader must not miss:
  ```
  > [!warning] Supplier closed in August
  > Order before 25 July.
  ```
  Types: note, abstract (summary, tldr), info, todo, tip (hint, important), success (check, done), question (help, faq), warning (caution, attention), failure (fail, missing), danger (error), bug, example, quote (cite). `> [!faq]-` starts closed and `> [!faq]+` starts open: use a closed one for detail most readers skip. Callouts can hold lists, links and other callouts (`> > [!tip]`). Use at most a few per note.
- **Highlight.** `==text==` for the one phrase to see first in a section.
- **Footnotes.** `Claim.[^1]` with `[^1]: Source.` at the end, or inline `Claim.^[Source.]`. Use them for sources and side remarks that would break the sentence.
- **Math.** `$E = mc^2$` in a line, `$$ … $$` on lines of their own. A `$` that cannot pair stays text, so prices like `$5 to $10` are safe.
- **Diagrams and tables.** ` ```mermaid ` blocks and markdown tables.
- **Tasks.** `- [ ]` open, `- [x]` done. Other marks (`- [-]` cancelled, `- [>]` moved) show as checked: write what the mark means in the line.
- **Tags.** `tags` in the front matter for groups; `#tag` in the text also shows as a tag.
- **Comments.** `%%text%%` hides text in the reader. It is still in the note: the person sees it in the editor and every assistant reads it. Never use it for secrets.
- **HTML.** Only these tags show: `<details>` with `<summary>`, `<kbd>`, `<sub>`, `<sup>`, `<br>`, `<u>`, `<mark>`, `<s>`, `<del>`, `<ins>`, `<small>`, `<abbr title="…">` and `<span>`. Any other tag shows as text. Prefer markdown; use `<details>` for a long part most readers skip, and `<kbd>` for keys.

Not shown:

- Images and files. Notes hold text only. An image from the web (`![alt](https://…)`) shows as a short placeholder with its alt text and a link that opens it; an embedded file (`![[photo.png]]`) shows only its name. Describe it in words, or draw it with Mermaid or a table.
- Search and Bases blocks (` ```query ` and ` ```base `). The reader shows the query without results. List the notes with links instead.
- Plugin syntax, such as Dataview.

## One primary note per topic

- Each topic has one primary note. Add new facts to it as short lines with a date (`- 2026-11-29: delivery moves to Fridays.`). Create a new note only for a new topic.
- Before you add a line, ask: will someone need this line in a few months? When the answer is no, leave it out.

## Small notes and MOCs

- When a note grows past about 15,000 characters and covers sub-topics, propose a split before you append more. The note becomes a MOC, and each sub-topic moves to its own sub-note.
- Above 64 KB of text a split is overdue. The answers of `write_note` and `edit_note` then have a line with the note's size: propose the split to the person when you see it.
- The MOC lists each sub-note with one line. Each sub-note links back up to the MOC.
- Sub-notes of one project share a tag in the front matter (`tags: [menu]`), so `list_notes` with `tag` finds them as a group.

## Reading

- Pick notes by their description in `search_notes` results or in the MOC, then read only those.
- Read the MOC first, then only the sub-notes the task needs.
- Before you read a long note, get its size and headings with `get_note_metadata` (size in bytes) or `read_note` with `outline: true`. Then read only the `section` you need.

## Decisions

- Write a decision as: what was decided, why, what was rejected, and the date.
- Keep superseded decisions: mark them as replaced and link the new one.
