---
date: 2026-11-30
origin: product (owner answers on issue 46, 2026-11-30) and engineering (2026-11-30)
status: accepted
---

# 0126 The reader chooses the size of a note's text

Partly superseded on 2026-12-27 by [decision 0170](0170-the-editor-shows-a-note-as-it-is-read.md): the editor of a note follows the size too.

## Context

Notes are 15 px at every width, with a line height of 1.6 and headings in `em` ([decision 0062](0062-note-type-one-typeface-and-15-px.md)). The only way to read a note larger or smaller was the browser's zoom, which changes the whole page. Issue [#46](https://github.com/Boathouse-Group/caderno/issues/46) asked for a way to change the text of a note while reading it, and left open where the control sits, its steps, where the choice is kept, whether the editor follows and how it meets the accessibility baseline ([decision 0038](0038-accessibility-and-plain-language-baseline.md)). The owner answered all of them.

## Decision

- **Four fixed sizes: 13, 15, 17 and 19 px**, 15 px (`--text-note`) the default. They are written in rem (`0.8125rem`, `0.9375rem`, `1.0625rem`, `1.1875rem`), so the browser's zoom and its font size setting still apply on top. The line height stays 1.6 and the headings keep scaling from the text in `em`.
- **Three buttons in the note's action row**, under the title: "Smaller text", "Bigger text" and "Default text size", ghost icon buttons (`AArrowDown`, `AArrowUp`, `RotateCcw`) with a tooltip, in a group of their own ("Text size") after the note's actions, which goes to a second line on a phone. A button that would go past an end is `aria-disabled` and drawn faded, and so is the reset at the default; each stays in reach, so the focus is never lost. A `role="status"` element in the group, hidden from sight, says the size as a share of the default ("Text at 113%"), so a screen reader hears each change.
- **Wherever note content is read.** The size applies to the content of a note on the note page, of a built-in skill on its page (`/skills/<name>`, in the notes tree since [decision 0125](0125-skills-as-a-folder-in-the-notes-tree.md), so a skill reads like a note) and of a version in the note's history and the team's (`data-note-size` around the content, read by `prose-note` in `layout.css`). The buttons sit wherever the note's action row does: the note page and the built-in skill page, after the "Edit" button there. A history page reads the cookie and has no buttons. The title, the description, the properties, the editor and the legal pages do not change.
- **Kept per browser in a cookie the server reads**, `note-size` (`13`, `15`, `17` or `19`, a year, `SameSite=Lax`, not HTTP-only since the page writes it), read by the loads of the note page, the built-in skill page and both history pages, so the first HTML already has the size and nothing jumps. Anything else in the cookie is the default. It is not an account setting and has no localStorage copy.
- **Without scripts the buttons are a form post** to `/note-size`, which takes one step from the size in the cookie, sets it and goes back to the page (a path of this origin only, through the sidebar's `backTo`), the pattern of the sidebar's toggle ([decision 0063](0063-the-notebook-view-and-its-sidebar.md)). With scripts the page changes the size in place and writes the cookie itself. `src/lib/notes/note-size.ts` holds the sizes and the steps, and `NoteSizeButtons.svelte` the buttons, their form and the status.

## Consequences

- The privacy policy names the new cookie next to the sidebar's.
- At 19 px the reading column keeps its width (715 px below 1024 px, the whole note column from there), so lines hold fewer letters.
- A phone shows the size group on a second line under the eight actions, which keep their row.
- A browser without cookies keeps the default at each page load.

## Alternatives considered

- **A setting on the account.** It would follow the person to every device, but a size that suits a phone may not suit a desktop; the owner chose per browser.
- **A slider or free steps.** Four sizes are enough to read comfortably and keep the headings' proportions round.
- **The editor following the size.** The editor keeps its 19 px monospace ([decision 0062](0062-note-type-one-typeface-and-15-px.md)); the request was about reading.
- **localStorage only, or with the cookie.** The cookie alone lets the server draw the right size, which is all the request needs.
- **A form action on the note page.** A route of its own, like the sidebar's, keeps the size apart from the note's own actions and serves the skill page too.
- **The note page only.** The first version applied the size there alone; the owner asked for every place note content is read, since skills now sit in the notes tree and must read like notes.
- **Buttons on the history pages.** They have no note action row; a version follows the size chosen elsewhere.

## Related

- [Notes and folders](../features/notes-and-folders.md)
- [Skills](../features/skills.md)
- [Versions and activity](../features/versions-and-activity.md)
- [Design system](../features/design-system.md)
- [Architecture overview](../architecture/overview.md)
