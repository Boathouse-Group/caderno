---
date: 2026-11-27
origin: product (PM requirements for the notebook view, 2026-11-27) and engineering (2026-11-27)
status: accepted
---

# 0062 Note type: one typeface inside a note, at 15 px

Partly superseded on 2026-12-27 by [decision 0170](0170-the-editor-shows-a-note-as-it-is-read.md): the editor has the type of the note it edits, and no 19 px monospace.

## Context

A note's text was DM Sans and its headings, like every heading of the site, were Fraunces 600 ([decision 0060](0060-marinho-e-celeste-form-c-and-the-passagem-logo.md), kept by [decision 0061](0061-celeste-marinho-e-sol-form-c.md)). Inside a note the two typefaces compete: the notes the assistant writes are long and full of headings, and a serif heading every few lines breaks the reading. The PM asked for a single typeface inside the note. The product owner was away, so the PM also set an assumption still to be confirmed by the owner: the note's title becomes DM Sans too.

[Decision 0052](0052-reading-type-footers-and-wide-diagrams.md) had set notes large, 19 px on a phone and 20 px from 640 px, with line heights of 1.7 and 1.75. For the long notes the assistant writes, that shows a few paragraphs per screen. The PM asked for about 15 px with a line height of about 1.6, with the headings scaled down in the same proportion.

## Decision

- **Note text is 15 px at every width (`0.9375rem`), with a line height of 1.6.** Headings are sized in `em`, so they scale with it in the same proportion (`h2` 22.5 px, `h3` 18.75 px, `h4` 15 px); code inside a note keeps the plugin's 0.875 em. The reading column keeps its 715 px (`44.6875rem`).
- **The legal and docs pages keep 0052's sizes**, 19 and 20 px with 1.7 and 1.75, through `prose-page`: they are pages of the site, and the request was about notes.
- **The editor keeps its 19 px monospace** and the template preview its 18 px, as 0052 set them: the PM did not ask to change them, and a smaller editor is the owner's call (an open question in [design system](../features/design-system.md)).
- **The note's action icons stay 18 px**, the interface size, now a little larger than the reading text rather than smaller.
- **Inside a note there is one typeface, DM Sans.** The headings of the note's content (markdown `#` to `######`) are DM Sans, told apart from the text and from each other by size and weight only: `h1` and `h2` 700, `h3` to `h6` 600, at the typography plugin's sizes in `em` (`h2` 1.5 em, `h3` 1.25 em, `h4` 1 em). Their colour stays ink, and the Fraunces optical size and tracking are reset.
- **The note's title is DM Sans as well**, the PM's assumption. It is one token, `--font-note-title` in `theme.css` (the `font-note-title` utility on the note page's `h1`); setting it to `var(--font-display)` brings Fraunces back, with nothing else to change.
- **Where it applies:** every place that renders a note with `prose-note`: the note page (own, shared and team notes), versions in the history, the team history and skill previews. `--font-note` in `theme.css` names the typeface of all of them.
- **Fraunces stays** on the public site and on the titles and headings of every other page of the app. The legal and docs pages (`/privacidade`, `/termos`, `/ajuda/conector`) are part of the site and render through `NoteHtml kind="page"`, whose `prose-page` class keeps their Fraunces headings.

This supersedes the type sizes of decision 0052 for notes (it keeps them for the legal and docs pages), and the part of decision 0060 (and of 0061, which kept it) that set Fraunces 600 for the headings inside a note.

## Consequences

- Headings inside a note no longer match the headings of the page around it; the note reads as one block of one typeface under the page's header.
- Up to about twice as much text fits on a screen (24 px lines in place of 35, and a third more characters per line); on a phone the 15 px text is smaller than the 16 px of fields and the 18 px of the page's own copy.
- At 15 px the 715 px column holds longer lines than at 20 px, about 90 characters of DM Sans.
- Switching to the editor still shows larger, monospace text.
- The legal and docs pages keep their look, through a modifier they have to ask for.
- If the owner rejects the title assumption, the change is one line in `theme.css`; the end-to-end test that checks the title's family (`reading.e2e.ts`) changes with it.

## Alternatives considered

- **A narrower column with the smaller type**, to keep the line length of 0052. The PM asked for long notes to fit better, and the column's width is a decided rule; it is a question for the owner.
- **15 px on a phone and a little more from 640 px.** The PM gave one size in place of both.
- **Changing `prose-note` for every page that uses it, the legal pages included.** Simpler, but it would take Fraunces and the large type off pages of the site, against the requirement.
- **Fraunces for the title only, DM Sans for the content.** That is the state the token returns to; the PM chose DM Sans for the title until the owner decides.
- **Headings in navy or another colour.** The PM asked for hierarchy by size and weight only.

## Related

- [Design system](../features/design-system.md)
- [Decision 0052: reading type, footers and wide diagrams](0052-reading-type-footers-and-wide-diagrams.md)
- [Decision 0060: Marinho e Celeste, form C, and the Passagem logo](0060-marinho-e-celeste-form-c-and-the-passagem-logo.md)
- [Decision 0061: Celeste, Marinho e Sol, form C](0061-celeste-marinho-e-sol-form-c.md)
- [Decision 0063: the notebook view and its sidebar](0063-the-notebook-view-and-its-sidebar.md)
