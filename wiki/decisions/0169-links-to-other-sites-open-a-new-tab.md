---
date: 2026-12-27
origin: product (2026-12-27), details by engineering
status: accepted
---

# 0169 Links to other sites open a new tab

## Context

A link to another site in a note opened in the same tab and took the place of the notebook. The person had to come back with the browser's Back button, and the page then rendered the note again. Only the link to a blocked image opened a new tab ([decision 0049](0049-share-acceptance-and-fifth-milestone-answers.md)).

## Decision

**In a note, a link to another site opens a new tab.** It has `target="_blank"` and `rel="noopener"`, so the new page has no handle on the notebook.

- **What counts as another site.** An `http` or `https` address whose origin is not the origin of the page that shows the note. The browser's render worker knows that origin, so a self-hosted instance needs no configuration.
- **What stays in the tab.** Links between notes (wikilinks and markdown links), links to a part of the page, footnotes, and a whole address of this same instance. Addresses for other apps (`mailto:`) are as before.
- **Where.** Everywhere a note renders in the reader: the note page with its embedded notes, both version histories and the pages of the built-in skills. Legal and docs pages and emails (the `document` flavour) do not change.
- **Screen readers hear "(opens in a new tab)"** after the words of the link, as for a blocked image. The words are not on screen, and text copied from a note leaves them out.
- **The renderer sets the attributes after the sanitiser.** A note cannot set or remove them.
- **The referrer does not change.** The site's policy (`strict-origin-when-cross-origin`) applies, so the other site learns the origin of the instance and never the path of a note. The link to a blocked image goes on sending none.

## Consequences

- The note and its scroll stay where they were.
- A person who wants a link in the same tab has to copy its address.
- Proved by `src/lib/markdown/render.spec.ts` ("links in notes") and `tests/e2e/note-layout.e2e.ts`.

## Alternatives considered

- **A click handler on the note.** It would need a script for what an attribute does, and the browser's status bar and menus would not know. Rejected.
- **A new tab for every link, notes included.** Reading from note to note would leave a trail of tabs. Rejected.
- **An icon beside each external link.** Not asked for, and it adds noise to a note with many links. Rejected.
