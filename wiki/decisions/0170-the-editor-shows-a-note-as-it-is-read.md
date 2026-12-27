---
date: 2026-12-27
origin: product (2026-12-27), details by engineering
status: accepted
---

# 0170 The editor shows a note as it is read

## Context

The editor was CodeMirror with the raw markdown in a 19 px monospace, in a frame ([decision 0062](0062-note-type-one-typeface-and-15-px.md)). A person who pressed Edit left the page they were reading for another one: other type, no title, tables as rows of `|`, and the place they wanted to change somewhere else on the screen.

The owner asked for editing and reading to look the same, with the line or part that is clicked shown in its markdown, as Obsidian's live preview does, and with no bar of formatting buttons, on the phone too. A first version on ProseMirror (a rich text editor that turns the note into its own document and writes markdown back) was built and set aside: it hides the markdown, which is what a person of Obsidian expects to see, and it writes back text in its own style.

## Decision

**The editor stays CodeMirror 6 on the note's own markdown, and draws it as the reader does.** What the person sees is decorations over the text; the text changes only where they write.

- **Every word stands where the reader has it.** The text has the reader's own styles (`prose-note`) and follows the size the reader chose ([decision 0126](0126-the-reader-chooses-the-size-of-a-notes-text.md)). The title, the description, the date and the tags stay in their places. Pressing Edit moves nothing by more than 1 px.
- **A part shows its markdown while the cursor is in it.**
  - Bold, italics, code, highlights, links and formulas in a line: that part alone.
  - The marks at the start of a line (`## `, `> `, `> [!note]`): while the cursor is in that line. A list's marker: while the cursor is at the marker.
  - What the reader draws as one block (a table, a block of code, a Mermaid diagram, a `$$` formula, an embedded note, HTML, a callout that folds, a list or quote that holds one of these): the whole block. A click on a word in it puts the cursor on that word in the markdown.
  - The fences of a code block: while the cursor is in the block.
- **A note opens with nothing revealed**, so the first sight of the editor is the page as it was. While a mouse button is down nothing is revealed or hidden, or the text would move under the pointer.
- **The front matter is out of sight.** "Edit properties", where the note's actions are while reading, opens it above the title; so does the up arrow from the title. The editor of a built-in skill, whose page does not show the title from the text, has "Properties" as the first line.
- **A click on a task's box checks it.** It writes the mark between the brackets. In a block that is drawn whole, it does so only when each box has the state and the words of a task of the text; otherwise the block shows its markdown. The boxes of a note embedded in this one stay as they are, since their text is not here.
- **The cursor starts in the first words**, past the front matter and past the marks of their line, so a first key never goes before a `# ` that nobody sees.
- **The note stays as it is read until the editor has loaded**, with Edit marked as busy. When the editor does not load, the page says so and the note stays there to read.
- **A click on a link edits it; Ctrl and a click opens it** in a new tab, with ⌘ on Apple platforms, where Ctrl and a click open a menu. A phone has no such click, so there a link opens only from the note as it is read.
- **No bar of buttons, anywhere.** Ctrl (Cmd) with B, I and K write bold, italics and a link.
- **Blocks are drawn by the reader's renderer** (`renderInBrowser`, [decision 0149](0149-the-browser-renderer-and-its-build.md)), so a table or a callout is the same HTML after the same sanitiser. The rest is found by CodeMirror's incremental parser with Obsidian's syntax added, since the reader's parser would read the whole note at every key. A block that could not be drawn (no network, a part that did not load) stays as its markdown and is not tried again until the editor opens again.
- **The code is ours** (`src/lib/editor/`), on the CodeMirror packages already in the app. The editor still loads only when someone edits.

## Consequences

- The markdown the person did not touch stays as it was, for the assistants and for Obsidian. As before, a note with Windows line ends gets the others when someone writes in it.
- The editor has no frame and no ring around it; the text cursor shows where the focus is. It ends the editor's 19 px monospace of decisions 0052 and 0062.
- The styles in `editor.css` repeat the sizes of the reader's blocks. A change to the reader's spacing needs the same change there, and `tests/e2e/note-editor.e2e.ts` fails until it is made: it compares the place of every word in both modes, on a computer and on two phones, at the default size of the text. At the largest size the end of a title can be a little over 1 px away.
- A footnote's text stands where the markdown has it, and the reader has all of them at the end. When one is in the middle of a note, what follows it moves.
- What the reader hides stays in sight in the editor when it takes a block of its own: a comment (`%%` or `<!-- -->`), and a `<details>` with blank lines in it, which the editor shows open. The text under them moves by their height. A comment over the note's first heading also leaves the title in both places, over the note and in the text.
- The parser reads the front matter when the editor opens. One that someone closes later, over many lines and with an open code fence or comment in it, is read as markdown until the editor opens again: the look of what follows is wrong until then, and the text is not.
- A formula, an image or a link written over two lines is drawn in the first of them, and what follows it stays in the second, where the reader has it all in one line.
- As before, CodeMirror keeps only the lines near the screen in the page, so the browser's own search does not find the others while editing.
- The notes page on a phone no longer spreads the space left by a short note between its rows, which moved the note when its height changed.
- Proved by `src/lib/editor/*.spec.ts` and `tests/e2e/note-editor.e2e.ts`. In a note of 250 KB a key takes about 10 ms, and about 90 ms when all of it is one list of items of a few letters. A paragraph of tens of KB with thousands of marks in it is slow, and can stop the editor for seconds.

## Alternatives considered

- **A rich text editor (ProseMirror, Tiptap, Milkdown, Lexical).** Its document is not the markdown: what it does not know is lost or rewritten, and there is no markdown to show at the cursor. Rejected by the owner after a first version.
- **A ready live preview for CodeMirror.** Atomic Editor needs React; ProseMark and codemirror-live-markdown are early releases with their own look, their own parser of Obsidian's syntax and no drawing by our renderer. Compared by their documentation and code, without a trial. Rejected.
- **The whole line in markdown when the cursor is in it.** Simpler, and the line would move more at each click; Obsidian reveals the part. Rejected.
- **A preview beside the text.** Two copies of the note, and no room for it on a phone. Rejected.
