---
date: 2026-11-27
origin: product (owner's creative direction for the homepage, 2026-11-27) and engineering (2026-11-27)
status: accepted
---

# 0071 The homepage's line and highlighter marks

Partly superseded on 2026-11-27 by [decision 0073](0073-three-variants-of-the-line.md): the line has three variants, never unified. The hero's underline and demo stroke are the mock-up's drawing again, with steps alternating between two heights; the band after the hero is gone; the three steps share one continuous line behind their circles. The dark band's line, the writers' squares, the highlighter marks, the symbol and the footer's name stand as decided here.

## Context

The homepage had the right content in the right order ([public site](../features/public-site.md)), but its look was plain: headings, cards and one dark band, with "no decorative shapes" as the rule for public pages ([design system](../features/design-system.md)). The owner approved a creative direction for it, built from two things the Passagem logo already holds ([decision 0060](0060-marinho-e-celeste-form-c-and-the-passagem-logo.md)): **the line**, whose hand-drawn part is the person and whose steps are the assistant, and **highlighter marks**, blocks of the logo's sun and sky behind a title's keywords. Content and section order stay as they were; form C, Fraunces headings with DM Sans text, the buttons, the cards, the mini demo beside the title and the single dark band stay too ([decision 0065](0065-hero-mini-demo-and-the-dark-band.md)). The owner was away while this was built, so the details the direction left open take the most conservative option and are listed under Consequences as assumptions.

## Decision

### The line

- **Its drawing** follows the logo line of the signed-in header ([decision 0070](0070-the-logo-line-under-the-signed-in-header.md)): the hand in navy with two loops (first one curling downward, then a closed one upward, the mark's own loop), then steps in sky, all of one width, of different heights with no regular rhythm, rising overall to the right. The owner's reference drawings gave the position and size of each line; their steps, which alternated between two heights, were redrawn to that rule.
- **Its stroke** is a constant 4 px (`vector-effect: non-scaling-stroke`), with round caps and joins, however the drawing is scaled or stretched. Every line is decorative: `aria-hidden`, nothing to focus.
- **Where it runs:**
  - under the hero's title, about 360 px wide, half hand and half steps;
  - inside the hero's demo, between the assistant's answer and the note, a small stroke beside the caption "a mesma nota, escrita pelos dois" ("the same note, written by you both");
  - in a band right after the hero, edge to edge at every width (hand on the left half, steps on the right, 64 px tall, stretched), with "À mão: o que tu escreves" under the left half and "Em degraus: o que o assistente escreve" under the right; it replaces the grey line between the hero and the assistants;
  - through the three steps, renamed "Três passos, numa só linha" ("Three steps, on one line"): each number sits in a circle with a 2 px navy ring (1 on sun, 2 on white, 3 on sky) and the line runs from it towards the next: only the hand after 1, half hand and half steps after 2, only steps after 3. From 768 px the steps sit in three columns and the line crosses the gap to the next number; on a phone they stack and the line sits beside each number;
  - in the note history ("Um caderno que os dois leem e editam"): each version opens with a 44 px square holding its writer's stroke in ink, the mark's hand loop on sun for "Tu, no site" and its steps on sky for the assistant;
  - at the top of the dark band "Sempre.", edge to edge, the hand in white and the steps in sky.
- **The full-width line** appears only in the band after the hero and at the top of the dark band.
- **The last band** (sky) carries the logo's symbol, large and all in ink, to the right of the text.
- **The footer** of the homepage ends in the name from `PUBLIC_APP_NAME`, huge, in Fraunces, in the selection colour `#E4F2FD`, under the links and cut by the bottom of the page. It is decorative: `aria-hidden` and drawn by CSS generated content, so it is no text of the page.

### Highlighter marks

- One or two keywords of a title sit inside a block of colour: 6 px corners (`rounded-tag`), a little horizontal padding, a slight tilt between -2 and 1 degrees, always ink text. **Sun** for what belongs to the person, **sky** for what belongs to the assistant.
- **Where:** the hero ("Tu" sun, "teu assistente" sky), "Funciona com o **assistente** que já usas" (sky), "Um caderno que **os dois** leem e editam" (sun), "Três passos, **numa só linha**" (sky), "As tuas notas são tuas. **Sempre.**" (a sun block with ink text on the dark band, in place of the sun-coloured text), "Experimenta na tua próxima **conversa longa**." (sun on the sky band), and "março" in the history (sun). In the other sections, at most one mark per title and not on every title: "Para assuntos que **duram semanas**" (sun) and "**Tu decides** o que cada assistente vê" (sun); what the assistant does, sharing, plans and questions have none.
- **On a phone** a mark never breaks: each one is an inline block, which a line moves whole to the next line, so its words stay together. Only on a screen narrower than the marked words themselves would it wrap inside, which is better than a mark that scrolls the page sideways. At 390 px every mark fits one line in both languages.
- **In both languages** the marks come from the messages, in Paraglide's own markup: `"{#sun}Tu{/sun} e o {#sky}teu assistente{/sky}, no mesmo caderno."`. `m.key()` gives the plain sentence (the page title uses it), and `m.key.parts()` gives the parts, which `Highlighted.svelte` renders as text runs and spans through `segments()` in `src/lib/components/site/highlight.ts`. Nothing is rendered as HTML; unknown markup is dropped and its words stay plain.

### Contrast

Every new text pair is already in the table of [decision 0061](0061-celeste-marinho-e-sol-form-c.md): ink on sun 11.04:1 (also on the dark band and on the sky band, since the mark brings its own background), ink on sky 9.80:1. The lines and the footer's name are decoration, with no text to read, so they need no contrast; the footer's name, drawn by generated content, is outside axe's text checks.

## Consequences

- New: `HOME_LINES`, `HOME_STEP_LINES`, `HOME_WRITER_MARKS` and `HOME_LINE_STROKE` in `src/lib/brand.ts`; `HomeLine.svelte`, `Highlighted.svelte` and `highlight.ts` in `src/lib/components/site/`; a `word` prop on `SiteFooter.svelte`. `brand.spec.ts` checks every homepage line (steps of one width that start where the hand ends, irregular heights, rising to the right); `highlight.spec.ts` checks the segments, the tilts and that both languages mark the same titles with sun and sky only.
- Messages: the marked titles carry the markup in both languages; `home_own_title_accent` is gone, since "Sempre." is now a mark inside `home_own_title`; new `home_demo_line`, `home_line_hand` and `home_line_steps`.
- The rule "public pages have no decorative shapes" now has the homepage as its exception.
- `tests/e2e/site.e2e.ts` checks, at 390 and 1440 px, the lines (all `aria-hidden`, one 4 px non-scaling stroke, the bands edge to edge with their captions under each half, the underline under the title, the stroke between the answer and the note, the steps' rings and lines, the writers' squares, the symbol on the last band), every mark on one line in both languages with its colours, corners and tilt, the footer's name (decorative, generated, cut at the bottom, only on the homepage), the new section title and the plain page title, with no sideways scroll; axe still runs at 390 and 1440 px.
- Supersedes one detail of [decision 0065](0065-hero-mini-demo-and-the-dark-band.md): "Sempre." is a sun block with ink text instead of sun-coloured text. The dark band is otherwise as decided there.

Assumptions, the most conservative option each time, for the owner to confirm:

- **The footer's name only on the homepage.** The footer is shared by every page of the public site; the direction was written for the homepage, so the landing, pricing, legal and docs pages keep their footer as it was.
- **The steps lose their cards.** A line that runs from one number to the next cannot cross card borders, so the three steps sit in open columns: the ring, the line, the title and the text.
- **The symbol on the last band at the logo's own proportions** (its stroke grows with it), since it is the logo and not the line; and only from 768 px, since on a phone it would sit under the button and push the band taller.
- **No grey line between the hero and the assistants:** the band of the line takes its place.
- **The hero's bottom padding** went from 64 and 80 px to 40 and 48 px, and the demo's cards from 16 to 8 px apart with the stroke row between them, so the hero still fits a 1440 × 900 screen with the underline and the stroke added; the band follows right after.
- **The hero's title** has a line height of 1.1 instead of 1.05, so the marks of two lines do not touch, and is 44 px on a phone instead of 48 px, so "your assistant" fits one line at 390 px.
- **The last band's title** is 36 px on a phone, 48 px from 640 px and 60 px from 1024 px (48 and 60 px before), so "long conversation" fits one line on a phone and beside the symbol.
- **The footer's name** is `min(20vw, 17rem)`, so the whole name fits the width at 390 px.
- **The demo's caption** is real text, read in the demo's order between the answer and the note; the band's two captions are real text too. Only the drawings are hidden.
- **Which other titles get a mark:** the examples and control and privacy, both sun; none for what the assistant does (the assistants' title already marks "assistente"), sharing, plans and questions.
- **The tilts** come from a fixed list of six (-2, -1.5, -1, -0.5, 0.5 and 1 degrees), chosen from each sentence so the same title always leans the same way and two marks of one title lean apart.

## Alternatives considered

- **A markup convention of our own in the messages** (brackets or asterisks): Paraglide already parses `{#name}…{/name}` and compiles a `parts()` function, typed per message, while the plain call drops the markup.
- **Splitting each title into several messages:** a translator could no longer move the marked words within the sentence, and the hero would need five messages.
- **`{@html}` with markup in the messages:** never for message text.
- **The footer's name as text with `aria-hidden`:** axe checks the contrast of hidden text too, and a 1.1:1 name would fail; generated content is decoration only.
- **The line scaled with the page:** stretched to 1440 px the stroke would thicken; a constant 4 px matches the header's approach.
- **The full-width line in more places:** the direction keeps it to the band after the hero and the dark band, so it stays a moment.

## Related

- [Public site](../features/public-site.md)
- [Design system](../features/design-system.md)
- [Decision 0065: the hero's mini demo and the dark band](0065-hero-mini-demo-and-the-dark-band.md)
- [Decision 0070: the logo line under the signed-in header](0070-the-logo-line-under-the-signed-in-header.md)
