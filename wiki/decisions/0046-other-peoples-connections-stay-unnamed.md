---
date: 2026-11-26
origin: engineering (end-to-end security review 2026-11-26)
status: accepted
---

# 0046 Another person's connection stays unnamed in the owner's history and recycle bin

## Context

The owner of a shared folder saw, in the version history and the recycle bin, the name of the recipient's connection that made a change. Connection names belong to the recipient (a device, a client a dynamic registration named) and say more than the owner needs.

## Decision

- In a person's own history and recycle bin, a change made by someone else (the actor is not the owner) shows "A person you share this folder with", and a connection's name appears only when the connection belongs to the owner (`OtherConnections` in `src/lib/server/notes/history.ts`, `neutral` by default).
- The team space's admins keep the names (`named`): they audit the members' connections, as the audit log does ([decision 0028](0028-team-audit-log-and-revocation.md)).

## Consequences

- The owner still sees that someone else made the change and when, and can restore any version.

## Alternatives considered

- **Naming the recipient.** The owner knows whom they shared with; the label is enough to tell their own changes apart.
