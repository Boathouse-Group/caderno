---
date: 2026-11-27
origin: product (2026-11-27) and engineering (2026-11-27)
status: accepted
---

# 0070 The logo line under the signed-in header

Scope widened on 2026-11-27 by [decision 0072](0072-one-header-on-every-page.md): one header on every page, so the logo line closes the header of every page, signed in or not, the public site and the homepage included, and the grey separator is gone everywhere. The drawing, the stroke, the 12 px above the line and the 18 px under it on the app's pages stand as decided here.

## Context

The header of every page ended in a 1 px grey separator (`border-line`), with 16 px above and below its row and the page's own top padding under it (32 or 48 px), so on a wide screen the content started 125 px from the top. Product asked for the signed-in pages to carry the Passagem mark ([decision 0060](0060-marinho-e-celeste-form-c-and-the-passagem-logo.md)) as a line across the page in place of the separator, and for a more compact header.

## Decision

- **Where.** Every signed-in page: a signed-in person on a route outside the public site (`src/lib/components/site/public-routes.ts`), so the notebook view, a note's history, the settings and the app's other pages. The public site, the homepage included, keeps its header and the grey separator as they were.
- **What.** The grey separator goes. The header ends in a thin full-width logo line, the width of the screen at every size, the phone's included: hand-drawn in navy on the left half, with two loops (first one curling downward, then a closed one upward like the symbol's), and steps in sky on the right half, all of the same width as in the symbol, of different heights with no regular rhythm, rising overall to the right. It has no symmetry.
- **Drawing.** An SVG of `viewBox="0 0 1200 24"`, 24 px tall, stretched to the width with `preserveAspectRatio="none"`; both paths keep a constant 2.5 px stroke with `vector-effect="non-scaling-stroke"`, round caps and joins. The paths are product's reference drawing, kept in `LOGO_LINE` in `src/lib/brand.ts` and drawn by `src/lib/components/ui/LogoLine.svelte`; `brand.spec.ts` checks that the steps start where the hand ends, share one width and rise to the right.
- **Decorative.** `aria-hidden`, with no name and nothing to focus.
- **Spacing.** 12 px from the bottom of the header's row to the line (the row's padding goes from 16 to 12 px, `py-3`), and 18 px from the line to the start of the content (`pt-4.5` on the notebook view, the settings and a note's history). From the top of the screen to the page is now 110 px at every width, against 125 px before on a wide screen.
- **Static.** The line sits in the header, outside `<main>`, so it never moves on a page transition ([decision 0069](0069-page-transition-subir.md)).

## Consequences

- The phone menu now opens under the header's row, over the line, since the row is its positioning box.
- The other signed-in flows with their own column (the connect page, the setup wizard) keep their own top padding under the line.
- `tests/e2e/layout.e2e.ts` checks, at 390 and 1440 px on the notebook and the settings, that the line is there, `aria-hidden`, the width of the screen, 24 px tall, with 2.5 px non-scaling strokes, 12 px under the row and 18 px above the page, that the header has no bottom border, and that the homepage keeps its separator and has no line; its phone header check allows the taller header (under 100 px).

## Alternatives considered

- **Keeping the separator and adding the line under it:** two lines where one was asked for.
- **The line inside the page's width (1280 px):** the separator it replaces ran from edge to edge, and the request was the full width.
- **A scaled stroke:** stretched across 1440 px, the line would grow thick on the wide screens and thin on a phone; a constant 2.5 px keeps it the same everywhere.
- **The line on the public site too:** the homepage stays as it is, so only the signed-in pages change.

## Related

- [Design system](../features/design-system.md)
- [Decision 0066: one page width for signed-in pages](0066-one-page-width-for-signed-in-pages.md)
- [Architecture overview](../architecture/overview.md)
