---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0015 Paraglide for i18n

## Context

The app ships in Portuguese (pt-PT) and English from day one ([i18n](../features/i18n.md)). Messages appear in the web app, in emails and on the consent screen, so mistakes in keys or parameters should fail at build time.

## Decision

Use Paraglide JS: compile-time, typed and tree-shaken messages. The base locale is `en` and the second locale is `pt-pt`. Product copy in pt-PT uses "tu", which matches the decided tagline.

## Consequences

- A missing key or a wrong parameter is a type error ([testing](../operations/testing.md)).
- Only the messages a page uses reach the browser.
- The brand name is a message parameter taken from configuration ([decision 0011](0011-brand-from-configuration.md)).
- New locales are added by adding a message file.

## Alternatives considered

- **Runtime i18n libraries with string keys.** No compile-time checks on keys and parameters. Not chosen.
