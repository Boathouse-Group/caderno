---
date: 2026-11-27
origin: product (owner's review of the homepage, 2026-11-27) and engineering (2026-11-27)
status: accepted
---

# 0073 Three variants of the line

Corrected in place on 2026-11-27 (the amendment on the line under the hero's title), because it had not reached `main` yet. Once this decision is on `main`, a change means a new decision ([AGENTS.md](../../AGENTS.md)).

## Context

[Decision 0071](0071-the-homepage-line-and-highlighter-marks.md) drew every homepage line like the header's logo line ([decision 0070](0070-the-logo-line-under-the-signed-in-header.md)): two loops, then steps of one width at irregular heights. The owner's mock-up steps, which alternated between two heights, were redrawn to that rule. Seen on the page, the unification made every line a copy of the header's drawing, and the three steps were three separate, flattened pieces. The owner asked for three variants of the line, each in its own place, and for them never to be unified again.

## Decision

The line has three variants. Each is a separate named constant in `src/lib/brand.ts`, all drawn at a constant 4 px on the homepage (`HOME_LINE_STROKE`, `vector-effect: non-scaling-stroke`), round caps and joins, `aria-hidden`.

- **Short** (`HOME_SHORT_LINE`), the hero's mini demo: exactly the mock-up's drawing, a hand with one loop and then steps of one width that **alternate between two heights**. The irregular-steps rule does not apply to it.
  - In the mini demo, a 190 × 40 viewBox at its own size, left of the caption "a mesma nota, escrita pelos dois": navy `M8 6 C 8 22, 34 30, 44 20 C 52 12, 40 6, 36 16 C 32 28, 60 30, 80 30`, sky `M80 30 H104 V18 H128 V30 H152 V18 H182`.
  - **Amended the same day (owner's review, 2026-11-27):** the line under the hero's title is removed. It was a 360 × 30 drawing of the same kind (navy `M4 18 C 40 4, 72 28, 112 14 C 132 6, 138 26, 122 26 C 106 26, 112 6, 144 12 C 168 16, 184 18, 200 18`, sky `M200 18 H236 V6 H272 V18 H308 V6 H352`), and its constant is gone with it. The title and the lead sit at the hero column's gap again, 24 px and 28 px from 640 px, the rhythm the hero had before the line.
- **Long**, full width: the header's logo line (`LOGO_LINE`, 2.5 px) and the top of the dark band (`HOME_LONG_LINE`), as they were: two loops, then steps of one width at irregular heights, rising to the right, stretched edge to edge.
- **Three steps** (`HOME_STEPS_LINE`): **one continuous line** across the row of the three steps, behind the circles, which have a fill and sit on top. From 1 to 2 the hand, with a big loop like the logo's. Right after 2 the hand turns into steps. The steps pass circle 3 at the bottom, at the level of its centre, entering and leaving it low, and only then rise; from 3 onward only steps, rising.
  - The reference is a 1120 × 60 viewBox (`HOME_STEPS_ROW`): 52 px circles whose left edges sit at 0, 373 and 746, their centres on the line's level (y 30). Navy `M26 30 C 90 18, 200 56, 200 37.2 C 200 10.8, 261.6 2, 257.2 24 C 252.8 39.4, 217.6 37.2, 235.2 25.1 C 252.8 13, 279.2 19.6, 288 28.4 C 296.8 37.2, 340 34, 399 30 C 440 27, 470 42, 520 34`, sky `M520 34 H560 V24 H600 V31 H640 V18 H680 V25 H720 V30 H840 V17 H880 V23 H920 V10 H960 V16 H1000 V5 H1040 V12 H1080 V3 H1116`.
  - From 768 px the steps sit in three columns with no gap between them (the text keeps 24 px on its right), so the circles are a third of the row apart. The line is stretched (`preserveAspectRatio="none"`) without thickening, and placed so that the reference's circle centres land on the circles' at any width: it starts `26px - 100% × 26 / 1119` from the row's start and is `100% × 1120 / 1119` wide, since a third of the row stands for 373 units. The circles' centres are on the line's level and on the reference's centres at every desktop width.
  - **On a phone**, where the steps stack, each number has its own window on the same line beside it (`HOME_STEPS_WINDOWS`): the same paths, clipped to the stretch from that circle's centre to the next one's (the last to the line's end). Beside 1 the hand with its loop, beside 2 the hand turning into steps, beside 3 the steps passing low and then rising. The windows are hidden from 768 px and the row's line is hidden below it.

## Consequences

- `HOME_LINES` and `HOME_STEP_LINES` are gone. `HomeLine.svelte` gains `clip`, which hides what is outside the viewBox, for the windows, and `style`.
- The band of the line after the hero, with "À mão: o que tu escreves" and "Em degraus: o que o assistente escreve", is removed with its two messages. The hero's bottom padding and the assistants section are spaced like the other sections: 64 px under the hero on a phone and 96 px from 640 px, a 1 px `line` border, then 64 and 96 px above the assistants' title.
- The full-width line on the homepage is now only at the top of the dark band, besides the header's.
- `brand.spec.ts` checks each variant by its own rule: the short one is the mock-up's paths, with steps of one width alternating between two heights; the long one keeps two loops and irregular rising steps; the steps line starts at circle 1's centre, passes circle 2's, turns into steps before 3, sits at circle 3's level under the whole circle and only then rises irregularly; the windows run from centre to centre.
- `tests/e2e/site.e2e.ts` checks, at 390 and 1440 px: no band and no other edge-to-edge line but the dark band's; no line under the hero's title and the lead at the column's gap; the short variant's exact paths, the demo stroke at 190 × 40; on the desktop one line across the row with the circles on top, 52 px, their centres on the line's level and on the reference proportions within a few pixels; on a phone a window beside each number, level with it, inside the screen.

Assumptions, the most conservative option each time, for the owner to confirm:

- **The space after the hero** matches the other sections, including their 1 px grey border, which the band had replaced. The hero should still fit a 1440 × 900 screen; the last screenshot left about 20 px to spare, to be confirmed by the browser suite.
- **The phone's steps line** is three windows on the same line, one beside each number, rather than a vertical line between the circles, so the drawing stays the owner's and the stacked layout stays as it was.
- **The circles are 52 px** (48 px before), the reference's size, and the circle row is 60 px tall, the line's height.

## Alternatives considered

- **Keeping one drawing for every line:** the owner rejected it after seeing the page; each place has its own variant.
- **Circles at 373 / 1120 of the row with the line spanning the row exactly:** the circles would drift off the line's centres by up to 10 px at 768 px, since the circles keep 52 px while the line stretches. Placing the line from the circles' proportions keeps them exact.
- **A vertical line on the phone:** it would need a new, vertical drawing of steps and a new layout for the stacked steps.

## Related

- [Design system](../features/design-system.md)
- [Public site](../features/public-site.md)
- [Decision 0070: the logo line under the signed-in header](0070-the-logo-line-under-the-signed-in-header.md)
- [Decision 0071: the homepage's line and highlighter marks](0071-the-homepage-line-and-highlighter-marks.md)
- [Decision 0072: one header on every page](0072-one-header-on-every-page.md)
