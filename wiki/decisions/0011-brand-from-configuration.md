---
date: 2026-11-25
origin: product (planning session 2026-11-25)
status: accepted
---

# 0011 Brand from configuration

Partly superseded on 2026-11-26 by [decision 0060](0060-marinho-e-celeste-form-c-and-the-passagem-logo.md): the logo's mark, "Passagem", is a fixed drawing in the code and the icons; the name beside it still comes from configuration.

Partly superseded on 2026-11-28 by [decision 0086](0086-real-icon-urls-and-brand-icons-from-configuration.md): `APP_ICON_DIR` replaces the brand icons of an instance.

## Context

The product name Cais is provisional. A new name could come at any time, and self-hosted instances may want their own name. The name was later decided as Caderno ([decision 0054](0054-product-name-caderno.md)), which also lets the wiki use it in prose; the configuration rule below still holds.

## Decision

The code uses neutral names. The brand (product name and related strings) comes from configuration and not from literals in the code or the messages. Prose in the wiki says "the app" or "the notebook".

## Consequences

- Renaming the product is a configuration change plus assets.
- Messages and emails take the brand as a parameter ([i18n](../features/i18n.md)).
- Self-hosted instances can set their own brand ([self-hosting](../features/self-hosting.md)).
- The design system takes the logo from configuration too ([design system](../features/design-system.md)).

## Alternatives considered

- **Hard-code the working name.** Makes every rename a search and replace across the code and translations. Rejected.
