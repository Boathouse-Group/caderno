---
date: 2026-12-11
origin: product (2026-12-11)
status: accepted
---

# 0153 The connector deletes folders

Follows [decision 0035](0035-notes-and-folders-on-the-site.md), which set how the site deletes a folder. [Decision 0156](0156-one-lock-on-the-folders-of-an-owner.md) closes the limit that Consequences names for a note written at the same moment.

## Context

The connector can delete notes (`delete_note`) and never folders ([#142](https://github.com/Boathouse-Group/caderno/issues/142)). When an assistant empties a folder, or the person asks it to remove one that is already empty, the assistant has to ask the person to do it on the site.

## Decision

- **A folder never goes by itself.** It stays when its last note is moved or deleted.
- **A new tool, `delete_folder(path, recursive?)`.** By default it deletes only an empty folder. A folder with notes or sub-folders is refused, with the number of each at every level and the line that `recursive: true` deletes them too. With `recursive: true` every note in the tree goes to the recycle bin with a version each, the folders go, and the reply lists the notes.
- **One operation.** The tool calls the site's `deleteFolder`, with one more check (`emptyOnly`) in the same transaction. The refusals are the site's: what the connection cannot see, private and protected folders, protected notes, shared folders, skills and playbooks the person may not change, and the root of a share or team space.
- **An error never describes what the connection cannot see.** The refusals for hidden or marked content come before the count, so a count only has notes and folders the connection sees. They share one text, which names no cause and no note. Paths are the caller's own, never the path of a shared folder in its owner's notebook.
- **Without `recursive` no note goes to the recycle bin, whatever others write at the same moment.** The delete reads the folder's notes in its own transaction and stops when it finds one.
- **An edit of a connection and a folder delete by that connection never block each other for good.** The edit locks the connection's row in a mode that lets the delete write its versions (`FOR NO KEY UPDATE`), and locks the folders before the rows that link them to the connection. An edit that chooses a folder the delete took is refused like one that names an unknown folder.

## Consequences

- An assistant can tidy folders without the person, and cannot remove content with the folder unless the call says so.
- The shared text of the refusals is less precise: an assistant that could see a protected note in the folder is not told that this note is the cause.
- A refusal still tells an assistant that something in the folder cannot be deleted, even when the folder looks empty to it. [Decision 0044](0044-hidden-folders-answer-writes-as-not-found.md) hides a private folder from a write into it, and here that is not possible: the only other answer would be to delete a private folder the assistant cannot see.
- Deleting a folder removes it from the scope of every connection limited to it, not only the one that deletes. A restored note makes the folder again as a new one, which those connections do not see until the person edits them. The site's delete has the same effect.
- As with the site's delete today, a note written into the folder at the same moment can stay live while its folder row goes. No note is lost: it keeps its path, and the next note created in that folder makes the row again. Until then `list_folders` leaves the folder out, its page answers 404, `delete_folder` answers `not_found`, and a connection limited to that folder does not see the note. Creating the folder also brings it back.
- The reply lists at most 500 notes, as `list_notes` does, with the count of all of them.

## Alternatives considered

- **Delete a folder automatically when its last note leaves.** An empty folder can be on purpose: just created, or about to receive notes. Rejected.
- **A tool for empty folders only.** An assistant asked to remove a folder with notes would have to delete them one by one, and its sub-folders from the inside out. Rejected.
- **A restore tool in the connector.** It would let an assistant undo its own delete. It is a separate question, out of scope here; the person restores notes on the site.

## Related

- [MCP connector](../features/mcp-connector.md)
- [Notes and folders](../features/notes-and-folders.md)
- [Private folders and protected notes](../features/private-folders-and-protected-notes.md)
- [Folder sharing](../features/folder-sharing.md)
