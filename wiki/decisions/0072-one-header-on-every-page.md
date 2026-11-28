---
date: 2026-11-27
origin: product (owner's measurements and PM requirements, 2026-11-27) and engineering (2026-11-27)
status: accepted
---

# 0072 One header on every page

Partly superseded on 2026-11-27 by [decision 0073](0073-three-variants-of-the-line.md): the homepage's band of the line after the hero is gone, so the header's line and the dark band's are its only full-width lines. The header stands as decided here.

Partly superseded on 2026-11-27 by [decision 0074](0074-default-language-and-the-switch-in-the-footer.md): the language switch left the header, the phone menu included, for the footer of every page. The rest of the header stands as decided here.

## Context

The root layout drew two headers from one block of markup. On the public site, the homepage included, the header ended in a 1 px grey separator with 16 px above and below its row; on the app's pages, signed in, it ended in the logo line of [decision 0070](0070-the-logo-line-under-the-signed-in-header.md) with 12 px above and below. Signed in, the owner measured in Chrome at about 1200 px: the homepage's header 77 px tall with the separator, the notebook's 92 px with the line, and the content 1198 px wide on the homepage against 1214 px on the notebook. The PM asked for one header component, the same on every page, with only the menu items changing with the state, and for the header and the content to share their edges.

## Decision

- **One component.** `src/lib/components/site/SiteHeader.svelte` is the header of every page, rendered once by the root layout (`src/routes/+layout.svelte`): the public site, the app, the legal and help pages, sign-in, the connect (consent) page, the setup wizard and the unsubscribe page. No page and no route group renders a header of its own.
- **Same look everywhere.** The row is `max-w-7xl` (1280 px with its padding, `px-4`, `sm:px-8`), centred, the content's width, with 12 px above and below it (`py-3`); the logo line closes it at the full width of the screen, 24 px tall. There is no grey separator on any page. The header is 92 px tall at every width, signed in or not: a 44 px row, 12 px on each side and the 24 px line.
- **Only the items change.** Signed out: "Preços" and "Entrar" (no "Entrar" on the sign-in page itself, and neither item in the setup wizard). Signed in: "Notas", "Definições" and "Sair". The language switch shows in every state. The nav marker and the "Subir" transition work as in [decision 0069](0069-page-transition-subir.md); the line is outside `<main>` and never animates.
- **On a phone** (below 640 px) the same component keeps one line: the logo, the first item ("Notas" signed in, "Entrar" signed out) and the "Menu" button, which opens the rest in the popup card: "Definições", "Sair" and the language signed in; "Preços" and the language signed out. The language switch is 50 px tall on a phone (two 44 px targets in its frame), so it cannot sit in a 44 px row without making the signed-out header taller.
- **The same width on short and long pages.** The 16 px between the two widths was the browser's scrollbar: the homepage scrolls and took it, the notebook, shorter, did not. `html` now has `scrollbar-gutter: stable` (`theme.css`), so every page keeps the scrollbar's room and the header, the content and the footer have the same edges on every page. Playwright's Chromium hides scrollbars, so the end-to-end suite checks that the rule is on rather than the 16 px.
- **The homepage keeps its own line too.** The header's line and the band of the line after the hero ([decision 0071](0071-the-homepage-line-and-highlighter-marks.md)) play different roles (the header's edge and a section of the page), so both stay.
- **Footers.** The full footer of the public site and the short one of the app stay different ([decision 0052](0052-reading-type-footers-and-wide-diagrams.md)); both are already the one component `SiteFooter.svelte`, with no other copy of the short footer to merge.

Changes the scope of [decision 0070](0070-the-logo-line-under-the-signed-in-header.md): the logo line is now on every page, signed in or not, the public site included. The drawing, its stroke and the 12 px above it stand as decided there.

## Consequences

- The homepage and the other public pages are 15 px taller above their content (92 against 77 px); each page keeps its own top padding under the line.
- Signed out on a phone, "Preços" is now reachable from the header (it was hidden below 640 px), and the language switch moves into the menu, as it already was signed in.
- `tests/e2e/header.e2e.ts` compares, at 390 and 1440 px, the homepage, the pricing page and sign-in signed out with the homepage, the notebook and the settings signed in: the same height (92 px, within 1 px), one `aria-hidden` logo line the width of the screen and 68 px from the header's top, no bottom border, the row aligned with the content's maximum width and with the footer, and `scrollbar-gutter: stable`; it also checks the signed-out phone menu. `layout.e2e.ts` now expects the line on the homepage, and `page-transition.e2e.ts` checks that the line stays where it was from the notebook to the homepage.

Assumptions, the most conservative option each time, for the owner to confirm:

- **The 18 px under the line is the app's.** The notebook, a note's history and the settings start 18 px under it, as in decision 0070; the public pages, sign-in, connect, setup and unsubscribe keep their own top padding (the hero's 48 and 64 px, sign-in's 56 and 96 px), since their first section is laid out for it.
- **The phone menu for everyone.** Signed out on a phone, "Preços" and the language sit in the same menu as the signed-in items. Like the signed-in menu, it opens only with JavaScript; without it, a phone visitor keeps "Entrar" and the full footer's links, and the language comes from the browser.
- **The setup wizard and sign-in keep their exceptions:** no "Preços" or "Entrar" during setup, and no "Entrar" on the sign-in page.
- **The hero still fits 1440 × 900** with the header 15 px taller; the end-to-end check of the hero stays as it was.

## Alternatives considered

- **Two headers, one per audience:** what the owner measured as the problem.
- **The grey separator everywhere:** decision 0070 replaced it with the line, and the PM asked for the line.
- **The language switch in the row on a phone, signed out:** the row would grow to 50 px and the header to 98 px, against 92 px signed in.
- **`overflow-y: scroll` on `html`:** it also keeps the width, but draws an empty scrollbar track on every short page; `scrollbar-gutter: stable` keeps only the room.

## Related

- [Design system](../features/design-system.md)
- [Decision 0070: the logo line under the signed-in header](0070-the-logo-line-under-the-signed-in-header.md)
- [Decision 0071: the homepage's line and highlighter marks](0071-the-homepage-line-and-highlighter-marks.md)
- [Architecture overview](../architecture/overview.md)
