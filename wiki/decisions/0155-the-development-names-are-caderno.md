---
date: 2026-12-12
origin: product (owner decision 2026-12-12)
status: accepted
---

# 0155 The development names are Caderno

## Context

[Decision 0054](0054-product-name-caderno.md) named the product Caderno and kept the old working name in the identifiers of the development infrastructure: the database role and the databases. The addresses of the test emails kept it too. The repository is open source, and a name that the product no longer has confuses a person who sets it up ([#152](https://github.com/Boathouse-Group/caderno/issues/152)).

## Decision

The old name stays only in history: the wiki log, the raw sources, and decisions [0011](0011-brand-from-configuration.md) and 0054. Everything else in the repository uses the name Caderno:

- The development role is `caderno`, with the password `caderno_dev` in the examples and in CI.
- The databases are `caderno_dev` (the dev server), `caderno_test` (Vitest) and `caderno_e2e` (the end-to-end apps, [decision 0110](0110-end-to-end-tests-on-their-own-database.md)).
- The test emails are `team@caderno.test`, `support@caderno.test` and `review@caderno.test`. The domain `.test` is reserved, so no real mailbox has such an address.

This replaces the sentence of decision 0054 that kept these identifiers, and the same sentence of [decision 0075](0075-the-repository-moves-to-boathouse-group-caderno.md). The name of a local checkout's folder is each person's choice.

## Consequences

- An existing development install moves once, and keeps its data: [development](../operations/development.md) has the steps. Until then its `DATABASE_URL` in `.env` still works for the dev server, and an end-to-end run makes a new `caderno_e2e` on the same server. Vitest reads the committed `.env.test`, which has the new names, so it needs the move, or a `.env.test.local` with the old names.
- Local end-to-end tests of the site and of the review account need the new emails in `.env` and `.env.local`.
- Self-hosted installs change nothing: the Compose file and the Helm chart name their role and database `notebook`.
- The guards stay as they are. A test database must end in `_test` or `_e2e`, and a server in the production namespace is refused, whatever the name of the database.

## Alternatives considered

- **Keep the old identifiers.** Nothing breaks, but each new contributor types a name that means nothing to them. Rejected by the owner.
- **Names without the product, such as `notebook_dev`.** They match the Compose install, so a development database is easier to mistake for a real one on the same server. Rejected.
