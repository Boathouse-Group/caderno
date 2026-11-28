---
date: 2026-11-25
origin: product (planning session 2026-11-25)
status: accepted
---

# 0007 Folder sharing, option A

## Context

People need to share a folder of notes with someone else, and the recipient's assistant should be able to work in it. Several models were possible, from copying notes to moving ownership.

## Decision

Option A: the folder keeps its owner. A share is a record (folder, user, read or write). It appears to the recipient under "Shared with me". The recipient's connector sees the folder and its children inside the scope of that connection. There is no re-sharing in v1.

## Consequences

- One copy of each note exists, so there is nothing to sync ([folder sharing](../features/folder-sharing.md)).
- Scope enforcement has to cover shared folders in every tool ([connections and OAuth](../features/connections-and-oauth.md)).
- Open questions remain: re-sharing, wikilinks to invisible notes, deletion by the owner and whose quota applies.

## Alternatives considered

- **Copy the folder to each recipient.** Copies diverge. Rejected.
- **Transfer ownership to a shared workspace.** A larger model than v1 needs. Rejected for now.
