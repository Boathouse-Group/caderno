---
date: 2026-12-27
origin: product (2026-12-27), details by engineering
status: accepted
---

# 0171 The outline of a note opens from a button

## Context

The notes an assistant writes are long, and the only way through one was to scroll. The reader we used before this product showed the outline beside the note at all times. The owner asked for an outline again, opened from a button: one that is always visible takes the note's width, and a phone would need a different design.

## Decision

**A round button in the bottom corner of the note opens a list of its headings.** Choosing a heading goes to it and closes the list.

- **The button stays in view while the note scrolls.** It is `position: sticky` at the end of the note's box, so it is one design for every width, takes no room beside the text and never covers the footer. A place in the row of actions would scroll away with the title, and that row is full on a phone.
- **It is smaller on a phone**, 40 px instead of 48, so it covers less of the text. The area that answers to a touch stays above 44 px.
- **The list marks the heading in view** when it opens and indents each heading by the headings that hold it. A level the note skips or never uses takes no room.
- **While reading, the headings come from the page**, so the list says what the note shows. The title the page leaves out of the text, the headings of an embedded note and the hidden heading of the footnotes are not in it. Each one is a link to the heading's own address.
- **While editing, they come from the markdown being written**, a moment after the typing stops. Choosing one puts the cursor on that line. On a touch screen the text does not take the focus, so the on-screen keyboard stays closed.
- **A note with fewer than two headings has no button.** Neither has a page without scripts, nor a printed one.

## Consequences

- The button covers the end of a line of text in the corner when the text fills the note's column, as it does on a phone.
- `NoteEditor` gives its CodeMirror view to the page (`bind:view`), and `NoteBody` says when HTML is in place (`onplaced`).
- The outline finds headings with a parser of its own configuration, without inline syntax, so a paragraph of thousands of links does not hold the page. It then reads the words of each heading by the reader's rules, so the list has the same words in both, apart from rare markdown such as an image or an uncommon entity.
- Proved by `src/lib/notes/outline.spec.ts`, `src/lib/notes/outline.svelte.spec.ts` (the same words while reading and while editing), the stories of `NoteOutline` and `tests/e2e/note-outline.e2e.ts`.

## Alternatives considered

- **An outline always visible beside the note.** It takes the width of the note and needs another design on a phone. Rejected by the owner.
- **A list at the top of the note.** It pushes the text down and is out of reach in the middle of a long note. Rejected.
- **The outline from the server.** It parses the note already, but the list would say nothing of the text being edited. Rejected.
