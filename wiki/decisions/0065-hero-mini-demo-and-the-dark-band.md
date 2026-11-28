---
date: 2026-11-27
origin: product (owner's homepage brief, 2026-11-27) and engineering (2026-11-27)
status: accepted
---

# 0065 The hero's mini demo and the homepage's dark band

Partly superseded on 2026-11-27 by [decision 0071](0071-the-homepage-line-and-highlighter-marks.md): "Sempre." is a sun highlighter mark with ink text instead of sun-coloured text, and the band opens with the line edge to edge. The hero, the demo and the rest of the band stand as decided here.

Corrected in place on 2026-11-27 (four examples instead of six), because it had not reached `main` yet. Once this decision is on `main`, a change means a new decision ([AGENTS.md](../../AGENTS.md)).

## Context

The owner asked for two changes to the homepage. The demo of the conversation and the note it leaves sat below the title, so a visitor saw the title and the buttons but not what the app does. The owner wants that summary beside the title, inside the hero. The owner also wants the "As tuas notas são tuas. Sempre." section as a dark band, which gives the sun accent of [decision 0061](0061-celeste-marinho-e-sol-form-c.md) its first use ("Sempre."). The owner already approved the navy button on the last sky band and the white focus ring inside the navy card. The owner was away while this was built, so open details take the most conservative option and are recorded as assumptions in the [log](../log.md).

## Decision

### The hero

- From 1024 px the hero has two columns: the title, the lead and the buttons on the left, the mini demo on the right, centred on each other. Below 1024 px the mini demo comes after the buttons.
- The mini demo is compact: a card with the two messages ("Tu" and "O teu assistente"), then a card with the note ("O teu caderno", the "Guardado pelo teu assistente" chip, the folder path, the title, the decision, the two places and the next step). At 1440 × 900 the whole hero, header included, fits one screen.
- It is built in HTML and CSS, with real text. A screen reader reads it in order inside a group named "Exemplo: uma conversa com o assistente e a nota que fica no caderno"; the icons are decoration. It has no headings, so the page outline stays the title and the sections.
- It replaces the larger demo. The four examples further down are the fuller demonstration.
- The assistants stay in their own section right after the hero, as cards with a guide each. The hero carries no "Funciona com…" chips, which keeps it within one screen.

### The dark band

- The open-source section is the homepage's only dark band: `ink` background, white text, "Sempre." in `sun`.
- Its button ("Ver o código-fonte") is the primary sky button with ink text. The link to `/self-hosted` is white and underlined. Sky never becomes text, also on ink.
- The focus ring is white inside the band (`--focus-ring` set on the section), as inside the navy card.
- The band has no logo. When one is added, it uses the on-ink variant (white and sky).

### Contrast

The new pairs are in the contrast table of [decision 0061](0061-celeste-marinho-e-sol-form-c.md): white on ink 16.87:1 (text, the link, the focus ring), sun on ink 11.04:1 ("Sempre."), the sky button against ink 9.80:1 and on hover 8.30:1. All pass AA.

## Consequences

- `src/routes/+page.svelte`: a two-column hero, a compact demo and an ink band. The plans section after the band loses its top line.
- The section title is two messages, `home_own_title` and `home_own_title_accent`, so the accent can be coloured; the heading still reads as one sentence.
- `tests/e2e/site.e2e.ts` checks the demo beside the title at 1440 px and within the screen, below the buttons at 390 px, and the band's background, text, accent, button, link and white ring.

## Alternatives considered

- **Keep the full demo below the hero as well.** It would repeat the mini demo; the examples section already shows four requests and their notes.
- **Assistant chips in the hero.** They make the hero taller than one screen at 1440 × 900, and the next section lists the same assistants with their guides.
- **A navy or sun button on the band.** Navy does not show on ink (1.65:1); sun would compete with the "Sempre." accent. Sky with ink text is the primary button everywhere else.
- **A sky link on the band.** It passes on ink (9.80:1), but [decision 0061](0061-celeste-marinho-e-sol-form-c.md) keeps sky off text; white is clearer.

## Related

- [Public site](../features/public-site.md)
- [Design system](../features/design-system.md)
- [Decision 0061: Celeste, Marinho e Sol, form C](0061-celeste-marinho-e-sol-form-c.md)
