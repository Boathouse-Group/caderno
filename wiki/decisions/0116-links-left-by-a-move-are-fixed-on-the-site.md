---
date: 2026-11-30
origin: product owner (issue #36, 2026-11-30), details by engineering
status: accepted
---

# 0116 Links left by a move are fixed on the site, one note at a time

## Context

A move rewrites links only in the notes the caller may change ([decision 0020](0020-move-rewrites-only-writable-notes.md)). A move by an agent limited to some folders, by an agent with private or protected notes out of reach, or by a share recipient or team member leaves links in other notes that open nothing any more ([#36](https://github.com/Boathouse-Group/caderno/issues/36)). Nothing told anyone, and nothing helped repair them. The `move_note` description said links were updated "in every note".

## Decision

- **A notice on the note page.** At the top of a note that holds a link to a note that moved, the site shows "This note links to "{old}", which moved to {new}." with `{new}` a link to the note at its place now, or "{count} links in this note point to notes that moved." for several. A link counts only when it opens nothing for the reader now (`resolveLinks`) and a note the reader can open had a matching path before (its version history, `note_version.path`, matched the way `linkResolver` matches: the path first, then the name for a target without `/`, the most recent such path winning). That earlier path counts only when the reader could open it: inside the share or team space, and outside the private folders the reader cannot see. A note moved into a share from a private folder or from elsewhere in the owner's notebook gives a recipient no notice, so a recipient never learns where it was. Notes the reader cannot open, a note in the recycle bin and a target no note ever had give no notice, so nothing in it depends on notes the reader cannot open. Links that name a mount (`@…`) are left out. Inside a share or a team space, a link that opens a live note anywhere in the owner's notebook is never offered and never rewritten: it works for the owner, and the fix would break it.
- **One button fixes that note only.** "Fix the link" (or "Fix the links") posts to the note's `fixLinks` action, which works without JavaScript. It recomputes the moved links on the server, rewrites them with `rewriteLinks` in one transaction with the note locked, and records the change as an update by the person on the site, like any edit. A bare name is rewritten only when it is itself one of the moved links. It stays a bare name only when the new name opens the moved note among the notes the person can open; otherwise it becomes the note's path (`[[Old]]` to `[[B/New]]` when `Archive/New.md` also exists). Inside a share or a team space, and for an agent, it always becomes the path: the text belongs to the owner, whose bare names resolve among notes the reader cannot open, and checking those would tell the reader, through the rewritten text, that a hidden note of that name exists. A move rewrites bare names the same way. The button shows only to people who may change the note (`canChangeNote`): not in a read-only share, not in a protected note of a share or a team space. Without the button, the notice still shows. Afterwards the page says "Links fixed in this note."
- **The agent gets a fixed line.** Every `move_note` reply ends with "Links in notes this connection cannot change were left as they were. The person can fix them on the site.", the same every time, whatever the other notes hold. The tool's description says links are updated in the notes this connection can change.
- **Cost.** The page looks for moved links only among the note's own links that open nothing, then finds the earlier paths of those in one query (`movedLinkTargets`, a join of the reader's visible live notes with the versions that put a note at a new path: a create, a move, or a restore from the recycle bin under a new name). The query compares `lower(path)` with the targets as plain values, with no expression per row, and reads those versions through the partial index `note_version_place_idx` (note id and `lower(path)`, for create, move and restore versions). Inside a share or a team space one more query resolves the targets in the owner's whole notebook. A note whose links all open costs nothing extra.

## Consequences

- The person, a share recipient or a team member repairs broken links where they read them, and an agent learns nothing about notes outside its scope.
- Each note is fixed on its own; there is no list of every broken link in the notebook.
- Measured on a notebook of 5,000 notes with 20 versions each, a tenth of them moved, next to nine other accounts of 5,000 notes (`scripts/moved-links-timing.spec.ts`, median of 3 runs): the look-up took 70 to 89 ms before (a regular expression on every version of the owner's notes), and the earlier query alone 302 ms once other accounts filled the table, where the planner read the whole table. It takes about 6 ms now for the owner and for a recipient, with the index; without the index the new query still took 85 ms, which is why the index was added (migration `0020_note_version_place`). The migration builds the index without `CONCURRENTLY`, inside its transaction, so writes to `note_version` wait while it builds: about 250 ms for 200,000 rows, measured.
- Leaving out a link that opens a note of the owner outside the share lets a recipient tell, from a notice that does not show, that the owner has a note of that name somewhere: only for a name that a note inside the share once had.

## Alternatives considered

- **Telling the agent which notes kept the old links.** Leaks notes outside its scope. Rejected in decision 0020.
- **A reply line that depends on whether such notes exist.** Tells the agent that hidden notes link to the note. Rejected by the owner.
- **Fixing every broken link in the notebook at once.** More than the owner asked for, and it changes notes the person is not looking at.

## Related

- [Notes and folders](../features/notes-and-folders.md)
- [MCP connector](../features/mcp-connector.md)
- [Folder sharing](../features/folder-sharing.md)
- [Decision 0115](0115-links-to-notes-the-reader-cannot-open-look-missing.md)
