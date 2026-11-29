---
date: 2026-11-28
origin: product (owner decision 2026-11-28)
status: accepted
---

# 0086 Real icon URLs, and brand icons from configuration

Partly superseded on 2026-11-29 by [decision 0103](0103-a-sitemap-and-robots-txt-served-by-routes.md): `robots.txt` is served by a route, so `static/` keeps only the email logo. The icon routes stand as decided here.

## Context

Claude shows a generic icon for the Caderno connector. It does not use the `icons` of the MCP server info; it very probably asks Google's favicon service for the domain, and that service had no icon for it. On the hosted domain `/favicon.ico` answered 404, and the first `<link rel="icon">` was a `data:` SVG (the build inlined the small file), which favicon crawlers cannot use. Google also wants the icon at a real URL, in a size that is a multiple of 48 px.

Separately, a self-hosted instance can already change the name ([decision 0011](0011-brand-from-configuration.md)) but not the icons: they were files in `static/`, which the server serves before any route, so nothing could replace them.

## Decision

1. **Real icon URLs.** The app serves `/favicon.ico` (an ICO with 16, 32 and 48 px), `/favicon.svg`, `/favicon-48.png`, `/icon.svg`, `/icon-192.png`, `/icon-512.png` and `/apple-touch-icon.png`, all the small mark "recorte da volta" of [decision 0061](0061-celeste-marinho-e-sol-form-c.md). The head links the SVG, the 48 px and 192 px PNGs and the ICO first, by same-origin URLs, then the apple-touch icon and the manifest. The `data:` SVG link is gone.
2. **Served by one route, from the code.** Static files in `static/` win over routes, so the icons move to `src/lib/assets/icons/` and one route, `src/routes/[icon=icon]/+server.ts`, serves them with their content types and `Cache-Control: public, max-age=86400`. The defaults are bundled into the server build, so the image needs no files beside it. `scripts/render-icons.ts` renders the PNGs and the ICO there.
3. **`APP_ICON_DIR`.** A server-only variable (it names a path on the server, so it is not a `PUBLIC_` one; the name pairs with `PUBLIC_APP_NAME`) with the absolute or relative path of a directory. When set, the route serves the seven files from it, and so do the manifest's icons and the MCP server info icons, which point at the same URLs. The start stops, naming each file, when the directory or one of the files is missing, is not a regular file or is empty. Unset: the Caderno icons. The email logo is outside it.
4. The icons answer while a self-hosted install still waits for its setup, because the wizard's pages link to them.

## Consequences

- Google's favicon service and any other crawler can read the icon at `/favicon.ico` and from the head, which should replace the generic icon in Claude after the service refetches the domain.
- A self-hosted instance puts its own icons in a directory (in Compose and in Helm, `/data/icons` on the persistent volume needs no new mount) and sets `APP_ICON_DIR`. Replacing all seven files keeps the brand whole; the start refuses a half-branded install.
- The files are not fingerprinted, so a change to them reaches browsers within a day.
- Every icon request now goes through the hooks (the session lookup included), which static files skipped; the cache lifetime keeps this small.
- `static/` keeps only `robots.txt` and the email logo.

## Alternatives considered

- **Keep the files in `static/` and let operators mount over them.** The image would need a writable overlay per file, and the configuration would not be validated. Rejected.
- **A smaller set of files** (an ICO and an SVG, with the PNGs made at request time). It needs an image library for something done once per brand. Rejected.
- **Fall back to the Caderno icon for each missing file.** A rebranded install would show a mix of two brands. Rejected.
- **Rely on the MCP `icons` for Claude.** Claude does not read them, so the connector's icon would stay generic.
