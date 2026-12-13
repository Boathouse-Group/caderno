---
date: 2026-12-13
origin: product owner (issue #104), details by engineering
status: accepted
---

# 0162 The person sets the width of the sidebar, and the tree's indent stops

## Context

The notes sidebar had one width, 18 rem ([decision 0063](0063-the-notebook-view-and-its-sidebar.md)), and each level of folders added 25 px of indent with no end. A long name ended in an ellipsis after a few letters, and in a deep tree almost nothing of it was left. Nothing showed the rest of a cut name ([#104](https://github.com/Boathouse-Group/caderno/issues/104)).

## Decision

- **A handle in the gap beside the sidebar changes its width, from 1024 px.** The default stays 18 rem (288 px), the minimum is 16 rem (256 px) and the maximum 28 rem (448 px). The numbers are pixels at the browser's default text size. The page writes them in rem, so the sidebar grows with a larger text size.
- **The handle is a focusable separator** (`SidebarHandle.svelte`, the ARIA window splitter): its name, the panel it controls, its value, minimum and maximum, and the value in words ("288 pixels"). The left and right arrows move it by 16 px, and Home and End go to the limits. A drag works with a mouse, a finger and a pen, and Escape during a drag puts the width back.
- **The width is kept on the device**, as the open or collapsed state is: a cookie of its own (`notes-sidebar-width`, a whole number) that the server reads, so the first HTML is right, and localStorage. It is kept at the end of a drag and after each key. A stored value that is no whole number between the limits counts as no choice, so nothing else reaches the page's style.
- **The indent is 17 px a level and stops after four levels.** Deeper folders and notes keep the indent of the fourth. The lists stay nested at every level, so a screen reader still gets the depth.
- **Notes and folders of the same level line up**, at the owner's request in a review. A note's row starts with the space of a folder's arrow, so its icon and name are under those of the folders beside it, and at the top under those of Home. The space is padding on the note's link: no element is added to its row, and its background still covers the full width.
- **A cut name shows in full on hover**, in the browser's own tooltip. The page sets it only when the pointer reaches a name that is cut at that moment (`src/lib/notes/cut-names.ts`), so the HTML of a large notebook does not grow. A screen reader reads the whole name in any case, since only CSS cuts it.
- **The folder path at the top of the note page stays the answer to "where is this note"**: every folder in full, with a link, at every width. A folder name without spaces now wraps too.

## Consequences

- The columns and the collapse follow one CSS property, `--sidebar-width`, which the layout sets. A collapse moves the panel by what its column loses, at every width.
- The note column changes its width during a drag, so a long note lays out again as the handle moves.
- Below the fourth level the eye no longer tells a folder from its contents by the indent. The arrow, the folder icon and the path on the note page do.
- A note's name has 22 px less room than with its icon under the arrow. Its full text still shows on hover.
- The handle needs scripts, and it is hidden where the browser has none. The kept width still applies there.
- The privacy policy names the width beside the state of the sidebar.

## Alternatives considered

- **ui-sdk's Resizable.** It keeps each panel as a share of its group, so a kept width would change with the window, and the first HTML would need the window's size. Only its drag (`bindDrag` in `@ui-sdk/core`) is used.
- **The width in the cookie of the state.** The release before this one reads that cookie and would take a new form of it as no choice. Rejected.
- **A width kept on the account.** It suits one screen and not another, as the size of a note's text does ([decision 0126](0126-the-reader-chooses-the-size-of-a-notes-text.md)).
- **A `title` on every name.** It repeats every name of the tree in the HTML, also the ones that fit. Rejected.
- **Loading or drawing the tree folder by folder.** Deferred. The list of paths is the smaller cost and the rows of closed folders are the larger one, and [#159](https://github.com/Boathouse-Group/caderno/issues/159) holds the measurement and the next step: draw a folder's contents only when it opens.

## Related

- [Decision 0063: the notebook view and its sidebar](0063-the-notebook-view-and-its-sidebar.md)
- [Notes and folders](../features/notes-and-folders.md)
- [Design system](../features/design-system.md)
- [Architecture overview](../architecture/overview.md)
