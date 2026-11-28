---
date: 2026-11-26
origin: engineering (end-to-end security review 2026-11-26)
status: accepted
---

# 0044 A write into a folder the caller cannot see answers as "not found"

## Context

Reads of a private note already answered `not_found`, but writes answered `forbidden` ("This connection cannot write to …"), so a write connection or a write recipient could tell that a private folder exists by trying to write into it.

## Decision

A note write, a move, a folder creation or a folder rename whose target the caller cannot see (a private folder for an agent, a folder outside the connection's folders) answers with the same `not_found` error and message as a read of a missing note or folder (`notFound` and `folderNotFound` in `src/lib/server/notes/service.ts`).

## Consequences

- A connection limited to some folders gets `not_found` for a write outside them; the instructions already list the folders it can see.
- A write that succeeds still shows that the path was free; that is inherent to writing.

## Alternatives considered

- **Keeping `forbidden` with a vaguer message.** The different code alone tells the folder apart.
