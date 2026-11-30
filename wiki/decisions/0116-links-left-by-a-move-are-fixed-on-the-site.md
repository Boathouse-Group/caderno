---
date: 2026-11-30
origin: product owner (issue #36, 2026-11-30), details by engineering
status: accepted
---

# 0116 Links left by a move are fixed on the site, one note at a time

## Context

A move rewrites links only in the notes the caller may change ([decision 0020](0020-move-rewrites-only-writable-notes.md)). A move by an agent limited to some folders, by an agent with private or protected notes out of reach, or by a share recipient or team member leaves links in other notes that open nothing any more ([#36](https://github.com/Boathouse-Group/caderno/issues/36)). Nothing told anyone, and nothing helped repair them. The `move_note` description said links were updated "in every note".

## Decision

- **In the person's own notebook and in the team space.** The notice and the fix exist only for notes of the person's own notebook and of their team space, read on the site (`hasMovedLinkNotices` in the notes service). A team space hides nothing from a member: the team account that owns it holds notes only in the space, nobody signs in as that account to mark a folder private or a note protected, and a member lists every note it owns (proved in `src/lib/server/teams/teams.spec.ts`). In the team space only earlier paths inside the space count, and an agent gets no notice and no fix there. A note of a share has neither, for bare links and for path links: no notice, no button, and the `fixLinks` action refuses it. The owner of a shared folder sees the notice in the shared notes, which are in their own notebook.
- **A notice on the note page.** At the top of a note that holds a link to a note that moved, the site shows "This note links to "{old}", which moved to {new}." with `{new}` a link to the note at its place now, or "{count} links in this note point to notes that moved." for several. A link counts only when it opens nothing now (`resolveLinks`) and a live note had a matching path before (its version history, `note_version.path`, matched the way `linkResolver` matches: the path first, then the name for a target without `/`, the most recent such path winning). A note in the recycle bin and a target no note ever had give no notice. Links that name a mount (`@…`) are left out.
- **One button fixes that note only.** "Fix the link" (or "Fix the links") posts to the note's `fixLinks` action, which works without JavaScript. It recomputes the moved links on the server, rewrites them with `rewriteLinks` in one transaction with the note locked, and records the change as an update by the person on the site, like any edit. A bare name is rewritten only when it is itself one of the moved links, matched through `linkKey` like `linkResolver`, so `[[Old.md]]` counts and keeps its `.md`. It stays a bare name only when the new name opens the moved note; otherwise it becomes the note's path (`[[Old]]` to `[[B/New]]` when `Archive/New.md` also exists). The button shows only when the person may change the note (`canChangeNote`), and the action checks the same on the server: a team member sees the notice without the button on a team skill or playbook, and every member does in a read-only team space. Afterwards the page says "Links fixed in this note.", and only when a link changed.
- **What a move rewrites.** A move by the person or by an agent in the owner's notebook or in the team space rewrites bare names the same way, and for an agent always as the path: the agent's owner's bare names resolve among notes the agent cannot see, and checking those would tell the agent, through the rewritten text, that a hidden note of that name exists. A move inside a share never rewrites a bare name, because the owner's bare names resolve among notes the actor cannot see; path links are rewritten as usual.
- **The agent gets a fixed line.** Every `move_note` reply ends with "Links in notes this connection cannot change were left as they were. In a folder others shared with the user (not the team space), links by the note name alone were also left as they were. The person can fix links on the site, except in such a folder or where only team admins may change the note.", the same every time, whatever the other notes hold. The tool's description says links are updated in the notes this connection can change, and that in a shared folder (not the team space) links by the note name alone are not.
- **Cost.** The page looks for moved links only among the note's own links that open nothing, then finds the earlier paths of those in one query (`movedLinkTargets`, a join of the reader's visible live notes with the versions that put a note at a new path: a create, a move, or a restore from the recycle bin under a new name). The query compares `lower(path)` with the targets as plain values, with no expression per row, and reads those versions through the partial index `note_version_place_idx` (note id and `lower(path)`, for create, move and restore versions). A note whose links all open costs nothing extra. A note of a share with broken links pays for one mounts query (`resolveMount` in `workspace.movedLinks`) and then gets no notice.

## Consequences

- The person repairs broken links in their own notebook and in the team space where they read them, and an agent learns nothing about notes outside its scope.
- A share recipient gets no notice and no fix. The owner decided this (2026-11-30) after two findings: a notice in a share could tell a recipient an earlier private name of a note (a note renamed or moved out of a private folder inside the share), and a recipient who may write could probe the owner's note names through renames and the notices that did or did not follow. Without notices in shares there is nothing to learn either way.
- A move inside a share leaves bare names as they were. After a recipient's move in a share, a bare link is missing for the recipient. For the owner, missing with a notice, or it opens another note of that name.
- Neither finding applies to the team space, which has no private folder and no note a member cannot open (checked by engineering on 2026-11-30). A member's move there rewrites bare names, and a link a member breaks shows the notice to every member, with the fix for those who may change the note.
- Each note is fixed on its own; there is no list of every broken link in the notebook.
- Measured on a notebook of 5,000 notes with 20 versions each, a tenth of them moved, next to nine other accounts of 5,000 notes (`scripts/moved-links-timing.spec.ts`, median of 3 runs): the look-up took 70 to 89 ms before (a regular expression on every version of the owner's notes), and the earlier query alone 302 ms once other accounts filled the table, where the planner read the whole table. It takes about 6 ms now for the owner, with the index; without the index the new query still took 85 ms, which is why the index was added (migration `0020_note_version_place`). The migration builds the index without `CONCURRENTLY`, inside its transaction, so writes to `note_version` wait while it builds: about 250 ms for 200,000 rows, measured.

## Alternatives considered

- **Telling the agent which notes kept the old links.** Leaks notes outside its scope. Rejected in decision 0020.
- **A reply line that depends on whether such notes exist.** Tells the agent that hidden notes link to the note. Rejected by the owner.
- **Fixing every broken link in the notebook at once.** More than the owner asked for, and it changes notes the person is not looking at.
- **Notices and fixes in a share, limited to the places the reader could open.** Built first. Each limit closed one leak and left another (an earlier private name, a probe of the owner's names), and the owner chose to drop notices in shares rather than keep an accepted exception.
- **No notices and no bare-name rewrites in the team space either, as in a share.** Built for a few hours on 2026-11-30. It left members with bare links that stayed missing after every move and nobody who could fix them, to guard against leaks the team space cannot have.

## Related

- [Notes and folders](../features/notes-and-folders.md)
- [MCP connector](../features/mcp-connector.md)
- [Folder sharing](../features/folder-sharing.md)
- [Teams](../features/teams.md)
- [Decision 0115](0115-links-to-notes-the-reader-cannot-open-look-missing.md)
