---
date: 2026-11-26
origin: engineering (2026-11-26)
status: superseded
---

# 0016 Own design system on Tailwind v4 tokens, no component kit

Superseded on 2026-11-26 by [decision 0059](0059-ui-sdk-components-with-our-own-theme.md): the app moves to the ui-sdk components, themed by a file of our own.

## Context

The visual direction is part of the brand: light, spacious, with round pills and outlined cards with hard shadows ([design system](../features/design-system.md)). Component kits impose their own look, and overriding them costs more than building a small set.

## Decision

No third-party component kit. The tokens (colours, fonts, shadows, radii) live in the Tailwind v4 `@theme` block, and a small set of Svelte components (Button, Card, Input and a few more) is built on them. Headless primitives (Bits UI) are used only where accessibility needs them, for example menus and dialogs.

## Consequences

- The look matches the brand without fighting a kit.
- We maintain the components, and keep the set small.
- Accessibility behaviour comes from the headless primitives and not from hand-written code.

## Alternatives considered

- **A styled component kit.** Fast to start, hard to bend to the brand. Rejected.
- **Plain CSS with no tokens.** Harder to keep consistent across the reader, the settings and the emails. Rejected.
