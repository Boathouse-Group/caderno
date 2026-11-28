---
date: 2026-11-25
origin: product (planning session 2026-11-25)
status: accepted
---

# 0010 LLM Wiki in the repository as source of truth

## Context

Code agents will work on this repository session after session, and a co-maintainer joins the owner. Without a shared record, each session would have to rediscover the decisions and features.

## Decision

The repository follows the LLM Wiki pattern. `raw/` holds immutable sources, `wiki/` holds maintained pages (index, log, product, features, architecture, decisions, operations), and `AGENTS.md` is the schema with the maintenance rules. The wiki is the source of truth for product and engineering. A wiki lint runs in the tests and in CI. Everything is in English and nothing commercial or personal goes in, because the repository becomes public.

## Consequences

- A change that alters a feature updates that feature's page in the same commit.
- Every decision has a date and an origin.
- The lint catches broken links, orphan pages and pages missing from the index ([testing](../operations/testing.md)).
- The rules are in `AGENTS.md` at the repository root, with the operations for ingesting sources, answering questions and linting.

## Alternatives considered

- **Documentation only in an external tool.** Agents in the repository cannot rely on it, and it drifts from the code. Rejected.
- **A flat README and code comments.** Does not hold decisions and their history. Rejected.
