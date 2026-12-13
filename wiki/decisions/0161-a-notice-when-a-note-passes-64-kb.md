---
date: 2026-12-13
origin: product owner (issue #99), details by engineering
status: accepted
---

# 0161 A notice when a note passes 64 KB

## Context

A note holds at most 256 KB of text ([decision 0042](0042-a-byte-cap-per-note.md)). Below the cap nothing said that a note was large, so the person and the assistant learned it from a refusal. The cost of a large note is the assistant's context: to read 256 KB in full takes about 65,000 to 87,000 tokens, and 64 KB about 16,000 to 22,000, by language and markup. The built-in skill `note-conventions` asks for a split at about 15,000 characters when the note covers sub-topics ([decision 0105](0105-built-in-skills-for-note-practice-and-the-playbook-pointer.md)), but nothing says when a note has passed it ([#99](https://github.com/Boathouse-Group/caderno/issues/99)).

## Decision

- **A note is large above 64 KB**, strictly more than 65,536 bytes of UTF-8: `LARGE_NOTE_BYTES`, beside `MAX_NOTE_BYTES` in `src/lib/notes/limits.ts`. Nothing is refused: the cap and its refusal stay as they are. The size is said in KB, rounded up, so it never reads as 64.
- **The editor shows an information box below the text** with the size and a link to the advice on splitting. It is in `NoteEditor.svelte`, so a note and a copy of a built-in skill both have it.
  - It follows the text while the person types. The text is measured at most twice a second, whatever the typing speed.
  - Screen readers hear it once, when it appears, through the app's live region. A change of the number is silent.
  - Below the text it never moves the line being typed, and the person passes it on the way to Save.
  - The link opens `/skills/note-conventions` at "Small notes and MOCs" in another tab, so an unsaved text stays in the editor. That page shows the shipped text to a person with a copy of the skill too.
- **The answers of `write_note` and `edit_note` have one more line** when the stored note is large, in the person's own notebook, in a shared folder and in a team space. It gives the size and asks the assistant to propose the split. It is also the key `largeNote` of the structured content, null for any other note, as `usage` is.
  - The line is in the language of the account, the one its emails use. It is the language of the person whose connection wrote, and never of the folder's owner.
  - Only a large note reads that language. When the read fails the line is left out, since the note is stored already.
- **`note-conventions` keeps its advice at about 15,000 characters** and adds 64 KB as the point where a split is overdue.

## Consequences

- The shipped text of `note-conventions` changed, so a person with a copy of it sees that a newer default exists ([decision 0124](0124-a-built-in-skill-copy-is-written-at-the-first-save-that-changes-it.md)). It needs no entry in `EARLIER_DEFAULTS`, as that decision says.
- An assistant gets the line at every write of a large note, until the note is split.
- A rename of the heading "Small notes and MOCs" needs the same change in `SPLIT_ADVICE` (`src/lib/notes/skills.ts`), which holds the `id` the renderer gives the heading. A test renders the skill and fails without it.

## Alternatives considered

- **The box above the text.** It would push the text down under the person's cursor when it appears, and in a note of this size it is out of sight while writing at the end. Rejected.
- **The link in the same tab, with a question before leaving.** It interrupts, and the advice is most useful beside the text. Rejected.
- **The size on every keystroke.** The encoding is cheap, but a number that changes at each key is noise. Rejected for twice a second.
- **The line always in English**, as the connector's other lines. The issue asks for it translated, and the assistant repeats it to the person.

## Related

- [Decision 0042: a note holds at most 256 KB of text](0042-a-byte-cap-per-note.md)
- [Notes and folders](../features/notes-and-folders.md)
- [MCP connector](../features/mcp-connector.md)
- [Skills](../features/skills.md)
