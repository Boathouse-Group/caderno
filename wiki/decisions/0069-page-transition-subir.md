---
date: 2026-11-27
origin: product (owner, option 2 of a demo, 2026-11-27) and engineering (2026-11-27)
status: accepted
---

# 0069 The page transition "Subir"

## Context

Moving between the main pages of the app (from Notes to Settings, for one) swapped the whole content at once, so the app felt like static HTML. The owner saw a demo of a few short animations and chose option 2, "Subir": the content rises into place while the header stays still. The PM added how it applies inside a section, as an assumption for the owner to confirm.

## Decision

- **Only the content area moves.** The header, its navigation and the logo line under it stay still.
- **Between main sections** (Home of the site `/`, the notebook view, the settings): the old content fades out in 40 % of the time (120 ms), and the new one goes from opacity 0 to 1 while it rises 12 px into place, in 300 ms, on `cubic-bezier(.2,.8,.2,1)`, a curve that decelerates at the end. The header's marker of the current section (the `selection` box behind Notes or Settings) slides from one item to the other with the same duration and curve.
- **Inside a section** (a note, a folder, search, the recycle bin or "Shared with me" from the sidebar; another tab of the settings): the same entrance on the inner area only (the note column; the tab's content), and the old one goes at once without a fade, so two pages never show through each other. This is the PM's assumption, to be confirmed by the owner.
- **Never waiting.** The transition starts in SvelteKit's `onNavigate`, which runs once the new page's data is in, and the new page enters at once.
- **Everything else swaps at once:** the first load, a change of the query or the hash only (a search, a version in the history, the skip link), and any page outside the three sections (a note's history, sign-in, the public site).
- **Reduced motion** (`prefers-reduced-motion: reduce`) starts no transition: the swap is immediate, as before. A browser without the View Transitions API swaps at once too, and everything works the same.
- **Built with the View Transitions API.** `onNavigate` in the root layout calls `document.startViewTransition` and, while it runs, marks `<html>` with `data-page-transition="section"` or `"inner"` (`src/lib/components/site/page-transition.ts` decides which). The styles in `layout.css` name the elements from that mark: `#main` and the header's `.nav-marker` for a section, the element marked `data-page-transition-inner` (the notebook's note column, the settings' tab content) inside one; the rest of the page, `root`, does not animate. The marker is an empty `aria-hidden` span behind the label of the current item, and slides multiplied over the labels so they stay readable. No inline script, so the Content-Security-Policy is unchanged.

## Consequences

- Focus and the skip link are SvelteKit's as before: after a navigation the focus goes back to the start of the page, the first Tab is the skip link and it takes the focus to `<main>`.
- While a transition runs (at most 300 ms) the page takes no clicks, since the browser draws it from snapshots.
- The end-to-end suite runs with reduced motion, so the animation never slows it; `tests/e2e/page-transition.e2e.ts` asks for motion to check what each transition names, that the page ends visible and the skip link works, and checks reduced motion and a browser without the API.
- More pages can join by extending the sections in `page-transition.ts`.

## Alternatives considered

- **The other options of the demo:** the owner chose option 2, "Subir".
- **No animation**, as before: the owner wanted the app not to feel like static HTML.
- **Svelte transitions on each page** (`in:`/`out:`): they would run on the first load too, delay the swap until the old page has left, and need every page to opt in; the View Transitions API animates snapshots and leaves the pages as they are.
- **Fading the old page inside a section too**: between two notes it shows one through the other for a moment, the flicker the PM wanted to avoid.

## Related

- [Design system](../features/design-system.md)
- [Decision 0063: the notebook view and its sidebar](0063-the-notebook-view-and-its-sidebar.md)
- [Architecture overview](../architecture/overview.md)
