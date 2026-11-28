---
date: 2026-11-26
origin: product (owner, colour roles and small logo) and engineering (2026-11-26)
status: accepted
---

# 0061 Celeste, Marinho e Sol, form C

Partly superseded on 2026-11-27 by [decision 0062](0062-note-type-one-typeface-and-15-px.md): the typography this decision kept from 0060 changed inside a note, whose headings and title are DM Sans. The colour roles, the contrast table and the small logo stand.

Extended on 2026-11-27 by [decision 0065](0065-hero-mini-demo-and-the-dark-band.md): the homepage's dark band uses the sun accent on ink, and its pairs are in the contrast table below.

## Context

[Decision 0060](0060-marinho-e-celeste-form-c-and-the-passagem-logo.md) set the palette "Marinho e Celeste": navy for primary buttons and actions, sky as the third colour of patches, chips and the highlighted card. After seeing it in the app the owner swapped the roles of the two blues and added a yellow accent: sky becomes the primary colour, navy the colour of links, emphasis and the highlighted card, and sun the accent of tags and chips. Form C (1 px lines, small corners, soft shadows), the typography, the sizes and the logo stay as 0060 decided. The owner also rejected the upright-loop small mark of 0060, which differs from the symbol, and chose a crop of the symbol instead.

## Decision

### Colour roles

The values are tokens in `src/routes/theme.css`; ink, the greys, the lines, `selection`, `wash` and the reds stay as in 0060.

| Token          | Value     | Role                                                                                                                                                                                                                                                                          |
| -------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sky`          | `#89CDFC` | **Primary.** Primary buttons with ink text, the note's Edit button, the fill of checked checkboxes and radios (with an ink mark), fill highlights (text selection, search hits, the editor's selection), the large patches of the public pages.                               |
| `sky-hover`    | `#6BBEF7` | A primary button under the pointer, still with ink text.                                                                                                                                                                                                                      |
| `navy`         | `#123E86` | Links and emphasis text; check marks in lists, folder and action icons; the outline of checked checkboxes and radios, of focused fields and of the active choice card; the focus ring; the highlighted card (Team), with white text; the stronger chip (write access, admin). |
| `navy-hover`   | `#0E3270` | A navy button under the pointer.                                                                                                                                                                                                                                              |
| `on-navy-soft` | `#C9D7F0` | Secondary text on navy.                                                                                                                                                                                                                                                       |
| `sun`          | `#F7CD3A` | **Accent.** Tags and chips (#tags, "Current", "You", "Saved by your assistant") with ink text; inside the navy card, the check marks and the action button, with ink text.                                                                                                    |
| `sun-hover`    | `#EDBF1C` | A sun button under the pointer.                                                                                                                                                                                                                                               |
| `selection`    | `#E4F2FD` | Unchanged: the selected item, the active choice card inside a navy outline.                                                                                                                                                                                                   |

### Usage rules

- **Sky is never text, never an icon on its own and never the only outline of a control**: it is 1.72:1 on white. Every pair that has to be read or found uses navy or ink: links, action icons, check marks on white, and the outlines of fields, checkboxes and radios. Fields, selects, text areas, the editor and unchecked checkboxes and radios keep the `ink-muted` outline of 0060 (3:1 and more, WCAG 1.4.11); a checked checkbox or radio is a sky fill with an ink mark inside a navy outline, which gives the control its 3:1. A primary button keeps a sky edge, since its ink text identifies it, like the `line-strong` edge of a secondary button.
- **Buttons.** Primary: sky, ink text, `sky-hover` on hover. Secondary, ghost and danger as in 0060. On a coloured surface the primary action changes colour so that it shows: `navy` (white text) on a sky patch, such as the last band of the homepage, and `sun` (ink text) on a navy card. `Button.svelte` takes `variant="navy"` and `variant="sun"`; the ui-sdk parts read the same tokens through `data-variant="primary"`.
- **The highlighted card** (`Card tone="navy"`): navy with white text, `on-navy-soft` secondary text, sun check marks and a sun button. Inside it the focus ring is white (`--focus-ring` set on the card), since a navy ring does not show on navy. Card tones are `surface`, `navy` and `selection`.
- **Chips.** `Badge tone="sun"` for tags and chips, `navy` for the stronger of two states, `outline` and `danger` as before.
- **Patches.** The sky tiles of numbered steps, empty states and the error page, the chat bubbles of the homepage demo and the last band of the homepage stay sky with ink text. Feature icons stay navy on a `selection` tile.
- **Done steps** of onboarding look like checked boxes: sky with an ink mark inside a navy outline. The "waiting" dot is sky inside a navy outline, beside its words.
- **Emails:** the button is sky with ink text; links stay navy.

### Contrast

Computed with the WCAG 2.x formula (AA: 4.5:1 for text, 3:1 for focus rings and the parts that identify a control). Pairs of 0060 that did not change keep their values.

| Pair                       | Ratio          | Use                                                                                              |
| -------------------------- | -------------- | ------------------------------------------------------------------------------------------------ |
| ink on white               | 16.87:1        | text                                                                                             |
| ink-soft on white          | 8.19:1         | secondary text                                                                                   |
| ink-muted on white         | 6.39:1         | captions, bullets, the outline of fields and unchecked boxes and radios                          |
| navy on white              | 10.20:1        | links, emphasis, check marks, folder and action icons, checked outlines                          |
| ink on sky                 | 9.80:1         | primary buttons, the Edit button, the mark in checked boxes, patches                             |
| ink on sky-hover           | 8.30:1         | primary button on hover                                                                          |
| white on navy              | 10.20:1        | the Team card, navy chips, a navy button                                                         |
| white on navy-hover        | 12.29:1        | a navy button on hover                                                                           |
| on-navy-soft on navy       | 7.02:1         | secondary text on the Team card                                                                  |
| sun on navy                | 6.68:1         | check marks on the Team card                                                                     |
| ink on sun                 | 11.04:1        | tags and chips, the Team card's button                                                           |
| ink on sun-hover           | 9.69:1         | the Team card's button on hover                                                                  |
| ink on selection           | 14.79:1        | selected items                                                                                   |
| ink-soft on selection      | 7.18:1         | text in selected rows                                                                            |
| ink-muted on selection     | 5.61:1         | captions, control outlines in selected rows                                                      |
| navy on selection          | 8.95:1         | icons, links and the outline of the active choice                                                |
| ink on wash                | 15.46:1        | code, hover                                                                                      |
| ink-muted on wash          | 5.86:1         | hover, the copy field outline                                                                    |
| navy on wash               | 9.35:1         | icons on hover                                                                                   |
| danger on white            | 6.57:1         | error text, the danger chip                                                                      |
| white on danger            | 6.57:1         | destructive buttons                                                                              |
| danger on danger-soft      | 5.75:1         | error alert                                                                                      |
| navy ring on white         | 10.20:1        | focus                                                                                            |
| navy ring on sky           | 5.93:1         | focus on the sky band; the navy outline of a checked box against its fill                        |
| navy ring on sun           | 6.68:1         | focus next to a chip                                                                             |
| navy ring on selection     | 8.95:1         | focus                                                                                            |
| white ring on navy         | 10.20:1        | focus inside the Team card                                                                       |
| navy button on sky         | 5.93:1         | the button of the last homepage band against the band                                            |
| white on ink               | 16.87:1        | text and the link on the homepage's dark band ([0065](0065-hero-mini-demo-and-the-dark-band.md)) |
| sun on ink                 | 11.04:1        | "Sempre." on the dark band                                                                       |
| sky button on ink          | 9.80:1         | the dark band's button against the band; ink text on it as ink on sky                            |
| sky-hover button on ink    | 8.30:1         | the dark band's button on hover, against the band                                                |
| white ring on ink          | 16.87:1        | focus on the dark band                                                                           |
| navy on ink                | 1.65:1         | why the dark band has no navy button or ring                                                     |
| sky on white               | 1.72:1         | a sky fill against the page: never text, a lone icon or a lone outline                           |
| sun on white               | 1.53:1         | a sun fill against the page: never text                                                          |
| line, line-strong on white | 1.43:1, 1.69:1 | cards, separators, secondary button edges (as in 0060)                                           |

### The small logo: the crop of the loop

The small version of the Passagem mark is a crop of the symbol: the same two paths, unchanged, shown through `viewBox="6 22 62 62"` with a stroke of 10, which zooms on the loop and the first step. Its colours per background are the symbol's (navy and sky on white, white and sky on ink, all ink on sky). It is the favicon at 16 and 32 px (`src/lib/assets/favicon.svg`, white instead of navy when the browser is in dark mode, and `static/favicon-32.png`), the app icon (`static/icon.svg`, on a white rounded square), the manifest icons (`static/icon-192.png`, `static/icon-512.png`) and `static/apple-touch-icon.png`, and so the MCP server icons too. The source is `src/lib/assets/brand/passagem-crop.svg`, and `MARK_CROP` in `src/lib/brand.ts` carries its view box and stroke; `brand.spec.ts` checks that the crop reuses the symbol's paths. The full symbol stays from 64 px up, in the header, the footers and the email image. The upright-loop drawing of 0060 and its file are gone.

## Consequences

- `theme.css` gains `sky-hover`, `on-navy-soft`, `sun` and `sun-hover`; the ui-sdk primary button turns sky with ink text; a checked checkbox (ours and a note's task) gets the sky fill and the ink mark from one rule in the theme, which replaces the forms plugin's white mark.
- Beyond the tokens: Badge's `sky` tone became `sun` in every page, Card's `sky` tone became `navy`, Button has two new variants, the pricing page's Team card and the homepage's highlighted plan are navy cards, the last band of the homepage has a navy button, RadioCard, Checkbox and the onboarding markers use the checked-control look, and the email button is sky.
- End-to-end tests read the new colours: the Edit button in `note-layout.e2e.ts`, and the colour roles, the crop in the favicon and app icon, and axe on the pricing and teams pages in `site.e2e.ts`. `emails.spec.ts` checks the sky button.
- The owner's brief names small sun highlights on a dark band ("Sempre."); the public pages had no dark band then, so nothing used that role. [Decision 0065](0065-hero-mini-demo-and-the-dark-band.md) adds the band.

## Alternatives considered

- **A sky outline on checked controls.** Rejected: at 1.72:1 it does not show the control; the navy outline gives 10.20:1 on white.
- **A sky button on the sky band.** It would not show; ink was the other candidate for that button, and navy keeps it in the brand colours.
- **A navy focus ring inside the navy card.** It would not show; the ring turns white there.
- **The upright-loop small mark of 0060.** Rejected by the owner: it differs from the symbol.

## Related

- [Decision 0060: Marinho e Celeste, form C, and the Passagem logo](0060-marinho-e-celeste-form-c-and-the-passagem-logo.md)
- [Design system](../features/design-system.md)
- [Public site](../features/public-site.md)
- [Decision 0038: accessibility and plain language](0038-accessibility-and-plain-language-baseline.md)
