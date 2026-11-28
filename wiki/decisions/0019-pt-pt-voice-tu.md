---
date: 2026-11-26
origin: PM, to be reviewed by the owner (second-milestone brief)
status: accepted
---

# 0019 European Portuguese copy uses "tu"

## Context

The owner's general Svelte conventions say Portuguese projects address the reader as "você". The tagline decided in planning, "Tu e o teu assistente, no mesmo caderno", uses "tu", and the owner saw and approved the homepage sketch written in that voice.

## Decision

All interface copy and every email in pt-PT address the reader as "tu". English copy stays plain and warm.

## Consequences

- Message files (`messages/pt-pt.json`) and email texts follow it. Reviews flag "você" in product copy.
- The general convention still applies to other projects; this product is the exception.
- The owner may revisit it; until then it holds.

## Alternatives considered

- **"Você" everywhere.** Matches the general convention, clashes with the approved tagline and feels distant for a personal notebook.
- **Impersonal forms.** Avoid the choice but make short sentences long and vague.

## Related

- [i18n](../features/i18n.md)
- [Decision 0015: Paraglide](0015-paraglide-i18n.md)
