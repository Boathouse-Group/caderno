---
date: 2026-11-26
origin: product (fifth milestone, letter a, visual review) and engineering (2026-11-26)
status: accepted
---

# 0052 Notes read large, the app has a short footer, and wide diagrams scroll

Partly superseded on 2026-11-26 by [decision 0060](0060-marinho-e-celeste-form-c-and-the-passagem-logo.md): list bullets are tertiary grey (`#5A5F6B`) and numbers secondary grey, no longer coral, and checked tasks are navy. The type sizes, the footers and the diagrams stand.

Partly superseded on 2026-11-27 by [decision 0062](0062-note-type-one-typeface-and-15-px.md): notes are 15 px at every width with a line height of 1.6, in one typeface. The 19 and 20 px sizes below stay for the legal and docs pages, and the editor, the template preview, the column, the footers and the diagrams stand.

Partly superseded on 2026-12-27 by [decision 0170](0170-the-editor-shows-a-note-as-it-is-read.md): the editor has the type of the note it edits, and no 19 px monospace.

## Context

The PM's visual review of the fifth milestone found that Direction A was well applied but that notes read small for the audience, list bullets were almost invisible, task items showed a bullet and a checkbox together, the full marketing footer sat under every page of the app, and a Mermaid diagram on a phone shrank until its text could not be read. The cause of the first two was in the code: the typography plugin's `prose` class came after our `prose-note` utility in the stylesheet, so its 16 px size and grey bullets won over ours.

## Decision

- **Note type.** Rendered notes (`prose-note prose`) are 19 px on a phone and 20 px from 640 px, with a line height of 1.7 and 1.75. The reading column keeps its 715 px (`44.6875rem`, fixed so a larger type does not widen it). `prose-note` is written as `.prose-note.prose`, so it always wins over the plugin. The editor is 19 px monospace with a line height of 1.75; the template preview is 18 px monospace.
- **List markers** are coral (`#CA4A25`, 4.6:1 on paper, above the 3:1 that graphics need and the 4.5:1 of text) at 1.15 times the text size. Numbers in ordered lists are coral-deep (5.8:1) and semibold.
- **Task items** show only their checkbox, in the bullet's place, with the item's words as its label (the renderer wraps both in a `<label>`, which also fixes an axe "label" violation nobody had tested).
- **Footers per area.** The public site carries the full footer. Every other page carries a short one: the brand, "Um projeto open source da Boathouse Group" and the legal links. The public site is a fixed list of route ids in `src/lib/components/site/public-routes.ts`: the homepage, the landing pages (`/ligar/[client]`, `/usos/*`, `/equipas`, `/consultores`, `/empresas`, `/self-hosted`, `/precos`, `/fundadores`, `/convite/[code]`, `/migrar`, `/voltar`, `/modelos/[name]`) and the legal and docs pages (`/privacidade`, `/termos`, `/ajuda/conector`). A new page is part of the app until it is added there; a unit test checks that the list names only pages that exist.
- **Wide Mermaid diagrams scroll inside their box at their natural size.** The diagram is never drawn smaller than Mermaid draws it (its text stays at 17 px); when it is wider than the column, its box scrolls sideways, takes keyboard focus, and a line below it says so ("Este diagrama não cabe na página: desliza para o lado para o veres todo."), linked with `aria-describedby`. This applies at every width, not only on phones.

## Consequences

- Notes, versions, shared and team notes, skills previews and the legal and docs pages all change together, through `layout.css`.
- On a desktop, a diagram wider than 715 px now scrolls instead of shrinking.
- Pages in the app no longer link to the landing pages from their footer; the header and the settings keep their own links.
- No script was added to the page beyond the existing Mermaid code, and the Content-Security-Policy is unchanged.

## Alternatives considered

- **A full-screen view for diagrams** (a button that opens the diagram in a dialog, closed by a button or Escape). It needs a control added to every diagram inside sanitised note HTML, a dialog built outside Svelte, and a focus return; and a wide diagram would still need to scroll inside the dialog on a phone in portrait. Scrolling inside the block reaches the same size with no new control, works the same with touch, keyboard and screen reader, and keeps the reader in the note.
- **Shrinking a diagram down to a minimum scale** before scrolling. Two rules instead of one, and any shrink puts the text below the note's size.
- **Listing the app's routes instead of the public ones.** The app has more pages and gains them faster; a forgotten page would then show the marketing footer inside the app.
- **Dropping the plugin's `prose` class.** It carries the element styles (headings, lists, tables, code) we rely on; raising our specificity is the smaller change.

## Related

- [Design system](../features/design-system.md)
- [Visuals](../features/visuals.md)
- [Public site](../features/public-site.md)
- [Decision 0038: accessibility and plain language](0038-accessibility-and-plain-language-baseline.md)
