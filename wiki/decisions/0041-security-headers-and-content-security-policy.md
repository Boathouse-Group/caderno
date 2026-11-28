---
date: 2026-11-26
origin: engineering (end-to-end security review 2026-11-26)
status: accepted
---

# 0041 Security headers on every response, and a Content-Security-Policy for pages

## Context

No response carried security headers. Pages could be framed by another site, scripts from anywhere could run after an injection, and an image in a note, including a note in someone else's shared folder, loaded from any server, which tells that server who reads the note and when.

## Decision

- **Every response** (pages, endpoints, Better Auth's routes) carries `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` and `X-Content-Type-Options: nosniff`, and `Strict-Transport-Security: max-age=31536000; includeSubDomains` when `ORIGIN` is https (`handleSecurityHeaders` in `src/hooks.server.ts`).
- **Pages have a Content-Security-Policy** from SvelteKit's `csp` option (`vite.config.ts`, mode `auto`: nonces on rendered pages, hashes on prerendered ones): `default-src 'self'`, `script-src 'self'` plus the nonce, `style-src 'self' 'unsafe-inline'`, `img-src 'self' data:`, `font-src 'self'`, `connect-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`.
- **'unsafe-inline' for styles only**: Mermaid writes `<style>` elements and style attributes into its diagrams, CodeMirror and Vite insert `<style>` elements, and Svelte's `style:` directives render style attributes. Inline styles cannot run code; scripts stay nonce-only.
- **No `form-action`**: the consent and sign-in forms redirect to assistants and sign-in providers, which `form-action` would block.
- **Two pages may connect elsewhere**: `/setup` and `/settings/instance` read `<new address>/healthz` from the browser to prove a new public address, so their `connect-src` adds `http: https:`.
- **Images in notes are never loaded**: the renderer turns every image into a placeholder, "External image not shown: <alt text>" (`src/lib/markdown/render.ts`), since notes hold no files ([decision 0005](0005-no-attachments-text-visuals.md)). Emails the company writes keep their images.
- **The end-to-end suite fails on any policy violation** printed in a browser console (`tests/e2e/helpers/test.ts`, which every test imports).

## Consequences

- A new third-party script, font or connection needs a change to the policy in the same commit.
- A note that pointed at an image shows its alt text; the person can open the address themselves.

## Alternatives considered

- **Hashes for every style.** Mermaid generates its styles at run time, so no list of hashes can cover them.
- **Proxying note images through the app.** It would hide the reader from the image's server but turn the app into an open proxy; notes hold no images by design.
