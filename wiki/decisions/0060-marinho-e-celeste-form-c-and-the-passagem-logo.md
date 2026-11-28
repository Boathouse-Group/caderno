---
date: 2026-11-26
origin: product (owner, design system and logo) and engineering (2026-11-26)
status: accepted
---

# 0060 Marinho e Celeste, form C, and the Passagem logo

Partly superseded on 2026-11-26 by [decision 0061](0061-celeste-marinho-e-sol-form-c.md): the colour roles changed (sky is the primary colour, navy the colour of links, emphasis and the highlighted card, sun the accent of tags and chips), with a new contrast table, and the small mark is now the crop of the loop instead of the upright loop below. Form C, the typography, the sizes and the full logo stand as decided here.

Partly superseded on 2026-11-28 by [decision 0086](0086-real-icon-urls-and-brand-icons-from-configuration.md): the icon files moved from `static/` to `src/lib/assets/icons/` and are served by a route at real URLs, `favicon-32.png` is replaced by `favicon-48.png` and `favicon.ico`, and `APP_ICON_DIR` can replace them.

Partly superseded on 2026-11-27 by [decision 0062](0062-note-type-one-typeface-and-15-px.md): inside a note, headings and the note's title are DM Sans, no longer Fraunces. Fraunces stays for every other heading.

## Context

The first look of the app, direction A, used a sun, sea, rose and coral palette, thick ink outlines, hard offset shadows, pill buttons and decorative round shapes on the public pages. [Decision 0059](0059-ui-sdk-components-with-our-own-theme.md) moved the app to the ui-sdk components with a theme file of our own and left the final values open. The owner has now chosen them: the palette "Marinho e Celeste" (navy and sky on white), the shape "form C" (thin lines, small radii, soft shadows), and a new logo, "Passagem". They replace the visual language of direction A in the whole product.

## Decision

### Colours

All of them are tokens in `src/routes/theme.css` and nowhere else; components use the token utilities (`bg-navy`, `text-ink-soft`, `border-line`...).

| Token              | Value     | Use                                                                                                                                                 |
| ------------------ | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `paper`, `surface` | `#FFFFFF` | The page and the cards. No cream or beige on large backgrounds.                                                                                     |
| `ink`              | `#1A1D24` | All text.                                                                                                                                           |
| `ink-soft`         | `#4A4F5C` | Secondary text.                                                                                                                                     |
| `ink-muted`        | `#5A5F6B` | Tertiary text, captions, list bullets in notes, the outline of fields and the editor, the border of unchecked checkboxes and radios.                |
| `navy`             | `#123E86` | The brand: primary buttons (white text), links, action icons, check marks, checked checkboxes and radios, the logo.                                 |
| `navy-hover`       | `#0E3270` | A primary button under the pointer.                                                                                                                 |
| `sky`              | `#89CDFC` | The third colour: large patches, tags and chips (#tags, "New"), the highlighted pricing card (Team), homepage highlights. Text on it is always ink. |
| `selection`        | `#E4F2FD` | An interface colour, not brand: the selected sidebar item, the active choice card (with a navy outline), the active row.                            |
| `wash`             | `#F4F5F7` | A neutral tint for hover and for code, never a large background. Added by engineering; not one of the owner's colours.                              |
| `line`             | `#D5D8DF` | Cards and separators.                                                                                                                               |
| `line-strong`      | `#C3C7D0` | The outline of secondary buttons.                                                                                                                   |
| `danger`           | `#B42318` | Errors and destructive actions only, as text on white and as a button with white text.                                                              |
| `danger-hover`     | `#962015` | A destructive button under the pointer.                                                                                                             |
| `danger-soft`      | `#FDECEA` | The background of an error alert.                                                                                                                   |

The focus ring is 2 px of navy with a 2 px offset, on every interactive element.

### Shape

- **Outline** 1 px everywhere. No thick ink outlines.
- **Corners:** 8 px (`rounded-control`) for buttons, fields, list items and choice cards; 10 px (`rounded-card`) for cards and dialogs; 6 px (`rounded-tag`) for tags; 4 px (`rounded-check`) for checkboxes. No pills. Radio dots, status dots and the bullets of a list stay round.
- **Shadow:** one soft shadow, `shadow-card` (`0 1px 2px rgba(26,29,36,.06), 0 6px 16px rgba(26,29,36,.06)`), only on cards and popups (dialogs, the header menu, the note's "More" panel). Buttons have none. No hard shadows, and nothing moves on hover.
- **Sizes:** buttons and controls use 14 px interface text (`text-button`), with about 10 px / 18 px of padding, and a small size (`size="sm"`). On a phone every control is at least 44 px tall; from 640 px a button is at least 40 px (32 px small). Fields are 16 px on a phone, so the browser does not zoom on focus, and 14 px from 640 px. Note reading text keeps 19 px on a phone and 20 px from 640 px ([decision 0052](0052-reading-type-footers-and-wide-diagrams.md)).
- **Type:** Fraunces 600 for headings, DM Sans for everything else.

### Usage rules

- Primary button: navy, white text. Secondary: white, `line-strong` outline, ink text. Ghost: no outline. Danger: red, white text. Hover on secondary and ghost is `wash`.
- Tags and chips are sky with ink text; a stronger state (write access, admin, accepted) is a navy chip with white text; a quiet one is outlined.
- The selected item of a list or menu is `selection`; the active choice card is `selection` inside a navy outline.
- Decorative shapes are gone: no circles behind heroes, no coloured dots before section titles, no coral list markers. Feature icons sit on a small `selection` tile in navy; numbered steps on the public pages sit on a sky tile.
- The bottom band of the homepage is sky with ink text and a navy button.

### Contrast

Computed with the WCAG 2.x formula for every text and background pair in use (AA: 4.5:1 for text, 3:1 for focus rings and the parts that identify a control).

| Pair                   | Ratio   | Use                                           |
| ---------------------- | ------- | --------------------------------------------- |
| ink on white           | 16.87:1 | text                                          |
| ink-soft on white      | 8.19:1  | secondary text                                |
| ink-muted on white     | 6.39:1  | captions, bullets, fields, checkboxes, radios |
| navy on white          | 10.20:1 | links, icons, checked boxes                   |
| white on navy          | 10.20:1 | primary buttons, navy chips                   |
| white on navy-hover    | 12.29:1 | primary button on hover                       |
| ink on sky             | 9.80:1  | chips, the Team card, the homepage band       |
| ink-soft on sky        | 4.76:1  | allowed, but the Team card uses ink only      |
| ink on selection       | 14.79:1 | selected items                                |
| ink-soft on selection  | 7.18:1  | text in selected rows                         |
| ink-muted on selection | 5.61:1  | captions, control outlines in selected rows   |
| navy on selection      | 8.95:1  | icons and links in selected rows              |
| ink on wash            | 15.46:1 | code, hover                                   |
| ink-soft on wash       | 7.51:1  | hover                                         |
| ink-muted on wash      | 5.86:1  | hover, the read-only copy field's outline     |
| navy on wash           | 9.35:1  | icons on hover                                |
| danger on white        | 6.57:1  | error text, the danger chip                   |
| white on danger        | 6.57:1  | destructive buttons                           |
| white on danger-hover  | 8.35:1  | destructive button on hover                   |
| danger on danger-soft  | 5.75:1  | error alert                                   |
| navy ring on white     | 10.20:1 | focus                                         |
| navy ring on sky       | 5.93:1  | focus                                         |
| navy ring on selection | 8.95:1  | focus                                         |
| line on white          | 1.43:1  | card outline, separators                      |
| line-strong on white   | 1.69:1  | secondary button outline                      |

The two line colours are below 3:1, by the owner's choice, and are kept for what the outline does not identify: a card, a separator, and a button, which its text or icon identifies. Every control whose outline is the only sign that it is there needs 3:1 against its background (WCAG 1.4.11): text fields, selects, text areas, the file field, the read-only copy field, the note editor, checkboxes and radios. They all use `ink-muted` (6.39:1 on white, 5.86:1 on wash, 5.61:1 on selection); an invalid field turns `danger` (6.57:1) and a focused one navy. Extended by the owner on 2026-11-26: at first only checkboxes and radios had `ink-muted` borders, and fields had the 1.43:1 line.

### The Passagem logo

One line that starts handwritten, with a loop, in navy, and goes on as machine steps in sky: the person passes the pen to the assistant, in the same notes. Next to it, the name in Fraunces 600, which still comes from `PUBLIC_APP_NAME` ([decision 0011](0011-brand-from-configuration.md)).

- **Full mark** (from 64 px): the owner's drawing in a 100 × 100 box, stroke 8, round caps and joins. Source `src/lib/assets/brand/passagem.svg`; the paths live in `src/lib/brand.ts`, and `src/lib/brand.spec.ts` checks that every SVG file carries the same ones.
- **Simplified mark** (16 and 32 px only, the favicon): one open loop and two steps, stroke 12, filling the box. Source `src/lib/assets/brand/passagem-small.svg`. It waits for the PM's approval; until then it is in use but not final.
- **Colour variants:** on white, navy and sky; on dark (ink) backgrounds, the navy line becomes white and sky stays, with a white name; on sky, the whole mark and the name in ink, which is also the one-colour version. `Logo.svelte` takes `on="white" | "ink" | "sky"`.
- **Where:** the header and both footers (`Logo.svelte`, drawn inline from `brand.ts`, cropped to the line); the favicon (`src/lib/assets/favicon.svg`, the simplified mark, white instead of navy when the browser is in dark mode, with `static/favicon-32.png` beside it); the app icons (`static/icon.svg`, `static/icon-192.png`, `static/icon-512.png` and `static/apple-touch-icon.png`, the full mark on white); the web app manifest (`/manifest.webmanifest`, with the name from configuration); the MCP server icons, which point at `static/icon.svg` and `static/icon-512.png`; and the emails.
- **Emails:** most clients show no SVG, so the mark is a PNG, `static/email-logo.png` (168 × 84, drawn at 56 × 28), served by the app at `<ORIGIN>/email-logo.png` with alt text ("Logótipo" / "Logo") and its width and height set, followed by the name as text. The page CSP does not apply to email clients; nothing changes in it.
- The PNG files are rendered from `brand.ts` by `node scripts/render-icons.ts`, in Chromium, and committed; the SVG sources stay in the repository.

## Consequences

- Every page uses the tokens. The old tokens (`coral`, `coral-deep`, `sun`, `sun-soft`, `sea`, `sea-soft`, `rose`, `rose-soft`, the hard shadows, `radius-pill`, `color-outline`) are gone, and so are the `accent` prop of the landing pages and the `rose`, `sun` and `sea` tones of Card and Badge. Card takes `surface`, `sky` or `selection`; Badge takes `sky`, `navy`, `outline` or `danger`; Button takes `md` or `sm`.
- **Beyond tokens.** The ui-sdk part styles in `theme.css` read only tokens, but the new shape needed changes to the part styles too: the hover lift and the hard shadows were rules, not values; secondary buttons and dialogs now use two different line colours instead of one outline colour; the danger answer became a filled red button instead of an outlined one; the minimum height depends on the screen width (a media query); and the dialog's close button lost its round shape. The components outside ui-sdk (Button, Card, Input and the rest) and every page carried the look in utility classes and were edited one by one.
- A destructive button is now filled red everywhere, in lists too.
- The note editor's caret is navy, its selection sky and its active line `wash`. Mermaid diagrams draw on `selection`, sky and `wash`, with navy outlines.
- End-to-end tests that read the old look changed: the bullet colour in `reading.e2e.ts` and the focus colour in `keyboard.e2e.ts`. `site.e2e.ts` checks the logo, the icons, the email image and the manifest.

## Alternatives considered

- **Keeping the outline at 2 px and only changing colours.** Rejected by the owner: form C is part of the choice.
- **The full mark at every size.** At 16 px its loops clog into a blot, so the small sizes get their own drawing.
- **An SVG logo in emails.** Gmail, Outlook and others do not show it.
- **A PNG lockup with the name inside the image.** The name comes from configuration, so it stays text next to the mark.
- **Navy bullets in notes.** Navy is the colour of links and actions; tertiary grey keeps lists calm and separate from links.

## Related

- [Design system](../features/design-system.md)
- [Decision 0059: ui-sdk components with our own theme](0059-ui-sdk-components-with-our-own-theme.md)
- [Decision 0052: reading type, footers and wide diagrams](0052-reading-type-footers-and-wide-diagrams.md)
- [Decision 0038: accessibility and plain language](0038-accessibility-and-plain-language-baseline.md)
- [Decision 0011: brand from configuration](0011-brand-from-configuration.md)
