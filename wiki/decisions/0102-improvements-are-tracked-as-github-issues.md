---
date: 2026-11-29
origin: product (owner, 2026-11-29)
status: accepted
---

# 0102 Improvements are tracked as GitHub issues

## Context

Improvements found during the work (a review finding left for later, a follow-up a decision defers, an idea for a feature) were kept in the "Open questions" of feature pages, in the consequences of decisions and in reports. Nothing listed them in one place, and nothing showed which ones were done.

## Decision

Every improvement we want to make is a GitHub issue in [Boathouse-Group/caderno](https://github.com/Boathouse-Group/caderno/issues). An issue follows the rules of the repository: English, nothing commercial, no personal names other than the maintainers. Vulnerabilities never go in a public issue: they follow the [security policy](../../SECURITY.md).

The wiki keeps what is decided and built. When a page or a decision names work that is not done yet, it links to its issue. When the work is done, the change that does it closes the issue and updates the wiki.

## Consequences

- An agent that finds an improvement it does not make opens an issue, or names it in its report so that a maintainer opens one.
- "Open questions" on feature pages stay for questions that need a product answer, and link to an issue once one exists.
- The first issue is [#1](https://github.com/Boathouse-Group/caderno/issues/1), "End other sessions" in the Sign-in tab, which the passkey email of [decision 0101](0101-consent-and-a-new-client-secret-need-a-recent-sign-in.md) needs.

## Alternatives considered

- **A list in the wiki.** It would sit next to the decisions, but it has no state, no discussion and no link to the change that closes an item. Rejected.
- **GitHub Projects.** Useful later for planning; issues are enough to track the work now.
