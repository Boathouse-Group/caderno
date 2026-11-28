---
date: 2026-11-26
origin: product (fourth milestone, letter c) and engineering (2026-11-26)
status: accepted
---

# 0038 Accessibility and plain language are a tested baseline

Partly superseded on 2026-11-26 by [decision 0060](0060-marinho-e-celeste-form-c-and-the-passagem-logo.md): the focus ring is 2 px of navy, and coral is no longer a token. The bar, the tests and the rules stand.

## Context

The fourth milestone asked for a quality pass for the people who will use the app: phone, keyboard and screen reader (contrast, focus, labels), plain pt-PT error messages, empty states, and short interface copy without technical jargon. Without a rule and a test, each new page would drift back.

## Decision

- **WCAG 2.1 level AA is the bar**, checked by axe (`@axe-core/playwright`, tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`) on every page a person reaches, signed out and signed in, at 1440 and 390 px, in pt-PT, with dialogs and the editor open (`tests/e2e/accessibility.e2e.ts`). The sign-in page with a provider and the setup wizard are audited in their own tests. Any violation fails the suite.
- **Touch targets are at least 44 × 44 px** for every control on a phone, apart from links inside running text. A checkbox's whole row is its target (`tests/e2e/phone.e2e.ts`).
- **Every interactive element shows a focus ring** (3 px, sea), the first Tab stop is a skip link to the content, dialogs keep the focus inside and give it back on close, and no control traps the keyboard (`tests/e2e/keyboard.e2e.ts`).
- **One polite live region** in the root layout reads out messages that appear after a page has loaded. A success alert announces itself through it; an error alert has `role="alert"`; an info box is plain text. Messages that change in place (the search count, a saved setting) sit in an element with `role="status"` that stays on the page.
- **A design token that fails contrast is changed, not worked around.** Coral moved from `#E4572E` to `#CA4A25`, so paper text on it reaches 4.5:1.
- **Copy rules** (recorded in [i18n](../features/i18n.md)): one word per concept, from the [glossary](../product/glossary.md); no technical terms where a person reads them unless the sentence explains them; errors say what happened and what to do next in one or two short sentences; every empty state has one sentence and one next action; error pages never show raw errors.

## Consequences

- A new page joins the axe test's list in the same change, and fails the suite until it passes.
- Pages for the admin of a self-hosted install keep the terms an admin needs (SMTP, OpenID Connect, the redirect URI), and the connection guides keep the menu names of each assistant (OAuth in ChatGPT, MCP in Cursor and Claude Code), because those are the words on the other screen.
- The texts the PM approved verbatim (the homepage) and the legal drafts are outside the copy rules; only clear typos are fixed there.

## Alternatives considered

- **A manual audit only.** Cheaper now, but nothing stops the next page from failing.
- **Keeping the brighter coral and using it only for shapes,** with another token for buttons. Two corals that look alike would be used by mistake; one darker coral keeps the system simple.
- **`aria-live` on each alert as it appears.** Screen readers often miss a live region that arrives together with its text; a region that is always on the page is read reliably.

## Related

- [Design system](../features/design-system.md)
- [i18n](../features/i18n.md)
- [Testing](../operations/testing.md)
- [Decision 0019: Portuguese voice](0019-pt-pt-voice-tu.md)
