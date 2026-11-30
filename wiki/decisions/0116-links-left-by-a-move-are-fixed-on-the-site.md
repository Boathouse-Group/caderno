---
date: 2026-11-30
origin: product owner (issue #36, 2026-11-30), details by engineering
status: accepted
---

# 0116 Links left by a move are fixed on the site, one note at a time

## Context

A move rewrites links only in the notes the caller may change ([decision 0020](0020-move-rewrites-only-writable-notes.md)). A move by an agent limited to some folders, by an agent with private or protected notes out of reach, or by a share recipient or team member leaves links in other notes that open nothing any more ([#36](https://github.com/Boathouse-Group/caderno/issues/36)). Nothing told anyone, and nothing helped repair them. The `move_note` description said links were updated "in every note".

## Decision

- **A notice on the note page.** At the top of a note that holds a link to a note that moved, the site shows "This note links to "{old}", which moved to {new}." with `{new}` a link to the note at its place now, or "{count} links in this note point to notes that moved." for several. A link counts only when it opens nothing for the reader now (`resolveLinks`) and a note the reader can open had a matching path before (its version history, `note_version.path`, matched the way `linkResolver` matches: the path first, then the name for a target without `/`, the most recent such path winning). Notes the reader cannot open, a note in the recycle bin and a target no note ever had give no notice, so nothing in it depends on notes the reader cannot open. Links that name a mount (`@…`) are left out.
- **One button fixes that note only.** "Fix the link" (or "Fix the links") posts to the note's `fixLinks` action, which works without JavaScript. It recomputes the moved links on the server, rewrites them with `rewriteLinks` in one transaction with the note locked, and records the change as an update by the person on the site, like any edit. A bare name is rewritten only when it is itself one of the moved links. The button shows only to people who may change the note (`canChangeNote`): not in a read-only share, not in a protected note of a share or a team space. Without the button, the notice still shows. Afterwards the page says "Links fixed in this note."
- **The agent gets a fixed line.** Every `move_note` reply ends with "Links in notes this connection cannot change were left as they were. The person can fix them on the site.", the same every time, whatever the other notes hold. The tool's description says links are updated in the notes this connection can change.
- **Cost.** The page looks for moved links only among the note's own links that open nothing, then finds the earlier paths of those in one query (`movedLinkTargets`, a join of the reader's visible live notes with their create, move and restore versions). A note whose links all open costs nothing extra.

## Consequences

- The person, a share recipient or a team member repairs broken links where they read them, and an agent learns nothing about notes outside its scope.
- Each note is fixed on its own; there is no list of every broken link in the notebook.
- The earlier-path query has no index on `note_version.path`: it reads the versions of the reader's visible notes, through the index on the note id. An expression index can come later if it is ever slow.

## Alternatives considered

- **Telling the agent which notes kept the old links.** Leaks notes outside its scope. Rejected in decision 0020.
- **A reply line that depends on whether such notes exist.** Tells the agent that hidden notes link to the note. Rejected by the owner.
- **Fixing every broken link in the notebook at once.** More than the owner asked for, and it changes notes the person is not looking at.

## Related

- [Notes and folders](../features/notes-and-folders.md)
- [MCP connector](../features/mcp-connector.md)
- [Folder sharing](../features/folder-sharing.md)
- [Decision 0115](0115-links-to-notes-the-reader-cannot-open-look-missing.md)
