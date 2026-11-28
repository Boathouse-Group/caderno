---
date: 2026-11-28
origin: product (owner decision 2026-11-28)
status: accepted
---

# 0083 The privacy policy and the terms only on the hosted service

## Context

`/privacidade` and `/termos` render the texts of Boathouse Mast, Unipessoal Lda for its own service at caderno.io: its company, its processors, its retention periods, its addresses. The repository is public and anyone may install the product, so every self-hosted install served the company's texts as if they were its own, with the company named as the one responsible for the install's data. On a self-hosted install the admin answers for the data.

## Decision

- The two pages are served only where plans are configured (`PLANS_CONFIG` set, `plansEnabled()`, the signal the repository already uses for the hosted service). `legalPagesEnabled()` in `src/lib/server/legal/legal.ts` says so, and the load functions of `/privacidade` and `/termos` answer 404 without it.
- Every link to them goes with the pages. The layout passes `legal` to `SiteFooter.svelte`: without it the full footer has no Legal column and the short footer no legal navigation. The sentence "See also the privacy policy and the terms." of the connector documentation sits in a `{{#if legal}}` block of the content page ([public site](../features/public-site.md)), and the "Support" section stays only if that sentence or `SUPPORT_EMAIL` has something to show.
- Nothing else linked them: the sign-in and consent pages, the emails and the OAuth and MCP discovery documents (no `op_policy_uri`, `op_tos_uri`, `policy_uri` or `tos_uri`) never named them, and the app has no sitemap (`static/robots.txt` allows everything). `public-routes.ts` keeps both routes: they are public-site routes where they exist.
- A self-hosted admin who needs such texts writes their own and links them from outside the app.

## Consequences

- A self-hosted install has no privacy policy or terms page. The hosted service is unchanged.
- The texts stay in the repository, in the bundle and unused on a self-hosted install.
- The connector documentation on a self-hosted install names no company address and no legal page; its support address comes from `SUPPORT_EMAIL` ([self-hosting](../features/self-hosting.md)).
- Decision 0052's short footer ("the legal links") and the design system's footers read as the hosted service's.

## Alternatives considered

- **Serve the texts everywhere with the company's name replaced by configuration.** Legal texts about the company's processing cannot be edited by configuration. Rejected.
- **A generic template for self-hosted installs.** New legal wording needs the owner and a lawyer, and says things about an install the product does not know. Rejected for now.
- **Leave the pages and drop the links.** The pages would still answer on every install. Rejected.
