---
date: 2026-11-27
origin: product (owner's request for Home and favourites, 2026-11-27) and engineering (2026-11-27)
status: accepted
---

# 0064 Favourites belong to each person and follow the note

## Context

The product owner asked for a "Home" item at the top of the sidebar, opening the notes page with the person's favourites first and the recent notes after them, and for a star that marks a note as a favourite. Favourites belong to each person, also in a shared folder and a team space; the assistant does not touch them; a note in the recycle bin leaves them and comes back when restored; and a person must never see a favourite of a note they can no longer read. The owner was away while this was built, so open details take the most conservative option and are recorded as assumptions in the [log](../log.md).

## Decision

- **One table, `favourite`:** the person (`user_id`) and the note (`note_id`), with the moment it was marked, the pair as primary key and an index on the note. Both references cascade: deleting the person's account or the note (a delete for good, or the owner's account) deletes the favourite. Migration `0014_favourites`.
- **By note id, never by path.** Renames and moves change a note's path and keep its row, so the favourite follows them with no extra write. The recycle bin keeps the row with `deleted_at` set, so a favourite waits there and returns on restore, even at a new path; a new note at the same path is a new row.
- **Every read checks access now.** `listFavourites` reads the person's note ids and asks the workspace for the notes among them that the person can read (`notesByIds`): own notes with the site's scope, and each mount (accepted shares and the team space) with the scope that acts inside it, which hides the owner's private sub-folders and the recycle bin. The path returned is the one the person sees (`@<mount>/…`). A favourite of a note outside every current mount is simply not returned, so nothing about it (title, path, date) reaches the page. Marking and unmarking resolve the path the same way (`noteIdAt`), so a note one cannot read answers `not_found`.
- **Ending access deletes them too.** Revoking a share, removing it as recipient, leaving a team and being removed from it delete the person's favourites of notes in that folder (`forgetFavouritesIn`, next to `forgetInConnections`). Reads would hide them anyway; deleting them means a later share of the same folder starts with none. An admin's "Revoke all connections" leaves them alone, since the person keeps the team space on the site.
- **Site only.** No MCP tool reads or writes favourites, and the connector's tools show nothing of them. The star is a form post to a `favourite` action on the note page and on `/notes`, with `use:enhance`.
- **Not in exports.** The markdown export of the notebook and of the team space has no favourites, and an import creates none. Favourites are a person's view of the notebook, and a zip of markdown files has no place for them.

## Consequences

- Each Home load costs one query for the favourites plus one per mount, like the other listings of the workspace.
- The privacy text lists the notes a person marks as favourites with the rest of their notes.
- A favourite row may outlive access in one case: a note the owner moves out of a shared folder stays favourited but hidden, and shows again if it comes back into a folder the person can read.

## Alternatives considered

- **Favourites by path.** Every rename, move and folder rename would have to rewrite them, for every person who marked the note, and a new note at an old path would inherit a favourite.
- **A flag on the note.** It cannot hold one choice per person in a shared folder or a team space.
- **Hiding without deleting when access ends.** Simpler, but a folder shared again months later would bring back favourites the person no longer remembered choosing; ending a share already forgets it in the person's connections ([folder sharing](../features/folder-sharing.md)).
- **Favourites in the export** (front matter or a separate file). It would change the notes' text or add a file the import must learn to read, for a choice that belongs to the person and not to the notes.

## Related

- [Home and favourites](../features/home-and-favourites.md)
- [Decision 0063: the notebook view and its sidebar](0063-the-notebook-view-and-its-sidebar.md)
- [Decision 0021: shared folders as mounts](0021-shared-folders-as-mounts.md)
- [Architecture overview](../architecture/overview.md)
