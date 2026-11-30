---
date: 2026-11-26
origin: engineering after an independent review, confirmed by the PM (second-milestone brief)
status: accepted
---

# 0020 Moving a note rewrites links only where the caller may write

## Context

`move_note` keeps wikilinks working by rewriting the notes that point to the moved note. The first version rewrote every note of the owner. An agent limited to one folder could then change notes outside its scope, in private folders and in protected folders, and the reply listed their paths.

## Decision

`move_note` rewrites links only in notes the caller can change: for an agent, notes inside its scope that are not private or protected; for the person on the site, every note. Links elsewhere keep the old target and show as "missing" in the reader. A later site feature will offer the person to fix them.

Inside a shared folder a move also leaves links by the bare note name as they were, in the notes the caller can change too ([decision 0116](0116-links-left-by-a-move-are-fixed-on-the-site.md)).

## Consequences

- An agent never changes or learns about notes outside its scope through a move.
- Some links break after moves made by limited agents. The repair suggestion is planned in [notes and folders](../features/notes-and-folders.md).

## Alternatives considered

- **Rewrite everywhere as a system action.** Keeps links intact but breaks the scope promise and leaks note names. Rejected.
- **Refuse the move when outside notes link to it.** Leaks that such notes exist and blocks normal work. Rejected.

## Related

- [MCP connector](../features/mcp-connector.md)
- [Private folders and protected notes](../features/private-folders-and-protected-notes.md)
- [Decision 0116](0116-links-left-by-a-move-are-fixed-on-the-site.md): how the site offers to fix the links left behind, in the person's own notebook and the team space but never in a share, and why a move in a share leaves bare names alone
