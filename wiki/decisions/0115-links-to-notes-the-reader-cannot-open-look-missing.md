---
date: 2026-11-30
origin: product owner (issue #25, 2026-11-30), details by engineering
status: accepted
---

# 0115 Links to notes the reader cannot open look like links to missing notes

## Context

A note that a reader can open may link to a note that the reader cannot open: a note in a private folder (for an agent), a note outside a connection's folders, or a note of the owner outside a shared folder or a team space ([#25](https://github.com/Boathouse-Group/caderno/issues/25)). The site resolved wikilinks against the first 500 notes of the person's own list, so links in a large notebook showed as missing, a bare-name link in a shared note (`[[Plan]]`) could open the reader's own note of that name, and an owner-path link in a shared note (`[[Projects/Plan]]`) never resolved. `get_note_metadata` returned the link targets as written, with no way to tell which ones the caller could open. The wiki said that link lists returned to agents leave out notes in private folders, which the code did not do.

## Decision

- **One rule for every reader.** A note the reader cannot open behaves like a note that does not exist: private folders for agents, notes outside a connection's folders, notes outside a share or a team space. Nothing tells the reader whether the target exists.
- **One resolver** (`resolveLinks` in `src/lib/server/notes/workspace.ts`) serves the site and the connector. A target resolves in the notebook its note belongs to: the reader's own notebook, or for a note under `@mount/` the owner's notebook limited to what the reader can open in that mount, with the result shown as an `@mount/…` path. A bare name never opens a note of another notebook. A target that starts with `@` names one of the reader's mounts. The match is the one the site always used (`linkResolver`, `src/lib/markdown/extract.ts`): the exact path without `.md` and ignoring case, then the note name for a target without `/`, the first path in order when several notes share it, among the notes the reader can open only.
- **No cap.** The resolver reads only the notes whose path or name a target can match (`resolveLinkTargets`, `src/lib/server/notes/service.ts`), so it does not load the notebook's note list.
- **On the site** such a link looks exactly like a link to a missing note: its text stays, in the "missing" style, with the tooltip "No note you can open matches this link." ("Nenhuma nota que possas abrir corresponde a este link.") in place of "This note does not exist yet". The missing-link view offers no action, so there is no "create this note" action to restrict.
- **`get_note_metadata`** returns `links` as `{ resolved, unresolved }`: `resolved` holds the paths of the notes the caller can open (as the caller sees them, `@mount/…` inside a share or a team space), and `unresolved` the targets as written that open no note for the caller, missing and hidden together. The tool's description and the connector instructions say so. `read_note`, `search_notes` and backlinks are unchanged: backlinks already come only from notes the caller can see.

## Consequences

- A reader learns nothing about notes they cannot open from a link: missing and hidden targets give the same view and the same list.
- The same link can lead to different notes for different readers: a bare `[[Plan]]` opens the first note named Plan that each reader can open.
- Links in large notebooks resolve on the site, and owner-path links inside a share or a team space open the note in the mount.
- A recipient who may write in a share can test whether an owner-path link opens, and so learn the path of the shared folder in the owner's notebook. The owner accepted this (2026-11-30): a recipient learns that path and nothing else ([folder sharing](../features/folder-sharing.md)).
- [#36](https://github.com/Boathouse-Group/caderno/issues/36) (links broken by a limited agent's move) builds on the same resolver: a target that maps to null for the person on the site is a broken link.

## Alternatives considered

- **A distinct "hidden note" link.** It tells the reader that a note exists there, and so leaks what the owner kept out of reach. Rejected by the owner.
- **Leaving hidden targets out of `get_note_metadata`.** The targets are in the note's text, which the caller already reads, so leaving them out hides nothing and makes the list disagree with the note.
- **Resolving a shared note's links against the reader's whole workspace.** That is how a bare name opened the reader's own note. Rejected.

## Related

- [Notes and folders](../features/notes-and-folders.md)
- [Folder sharing](../features/folder-sharing.md)
- [Private folders and protected notes](../features/private-folders-and-protected-notes.md)
- [MCP connector](../features/mcp-connector.md)
- [Teams](../features/teams.md)
- [Decision 0044](0044-hidden-folders-answer-writes-as-not-found.md)
