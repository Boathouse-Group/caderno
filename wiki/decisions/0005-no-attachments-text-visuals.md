---
date: 2026-11-25
origin: product (planning session 2026-11-25)
status: accepted
---

# 0005 No attachments or image hosting, visuals in text

## Context

Assistants read and write text. Storing binary files brings storage costs, moderation duties and a heavier privacy surface.

## Decision

The app has no attachments and hosts no images. Visuals are text: Mermaid blocks rendered in the reader in v1, and Excalidraw in phase 2.

## Consequences

- Notes stay fully readable and editable by assistants and by export tools ([visuals](../features/visuals.md)).
- Export and import deal with markdown only ([export and import](../features/export-import.md)).
- The storage model has no blob store ([decision 0012](0012-postgresql-only-store.md)).

## Alternatives considered

- **Image uploads.** Needs object storage and content handling. Rejected.
- **Embedding external image links as the main route.** Notes would depend on hosts the product does not control, and assistants cannot read them. Not a first-class feature.
