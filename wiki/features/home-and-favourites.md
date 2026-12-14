---
status: done
phase: v1
updated: 2026-12-14
---

# Home and favourites

## Summary

"Home" is the first item of the notes sidebar. It opens the notebook's start page (`/notes`), which shows the person's favourites first and then the notes changed most recently. A person marks a note as a favourite with a star; favourites belong to each person, in their own notebook and in the shared folders and team space they can open.

Confirmed by the product owner (2026-11-27). Built 2026-11-27: the data model and its rules are [decision 0064](../decisions/0064-favourites-per-person-follow-the-note.md); code in `src/lib/server/notes/favourites.ts`, the `favourite` table (migration `0014_favourites`), `src/lib/components/notes/FavouriteStar.svelte` and the notebook view's pages. Proved by `src/lib/server/notes/favourites.spec.ts` (with each person's favourites in a shared folder and their end with the share), `src/lib/notes/tree.spec.ts` (a card's folder, "In Folder" for a shared one too) and `tests/e2e/favourites.e2e.ts`.

## Behaviour

### Home

- **Where.** "Home" ("Início" in pt-PT, a house icon) sits at the top of the folders card of the sidebar, before the tree, drawn like "Shared with me" and "Recycle bin" at its end. It links to `/notes` and is marked as the page on screen there (`aria-current="page"`). On a phone it is inside the "Open folders and notes" panel with the rest of the sidebar.
- **The page.** `/notes` shows no title and starts at Favourites ([#135](https://github.com/Boathouse-Group/caderno/issues/135)): its heading "Your notes" ("As tuas notas") is only for screen readers, and the tab keeps it in its title. Above Favourites there is only what shows when it applies: pending shares, the deleted note's notice, and the first steps and the templates of an empty notebook. Then come two sections: **Favourites** ("Favoritos") first, then **Recent** ("Recentes"), the ten notes changed last. There is one page, with no buttons to switch between the two.
- **Compact rows** (a PM decision, 2026-11-27, so that eight notes no longer take four screens of a phone). Both sections draw their notes the same way. On a phone they are one list in a single card, with a line between rows; from 640 px each note is a compact card, two per row. Each row opens the note and has a star at its right, vertically centred, that marks or unmarks it. The title is the note's title type (`font-note-title`), 16 px on a phone and 18 px from 640 px, on two lines at most and cut with an ellipsis after them, with a long word broken anywhere; under it one line holds the folder ("In Casa/Obras", or "Not in a folder", with the shared folder icon before a path in a shared folder or the team space) and the date, the folder cut short with an ellipsis so the date always shows. **The date is short** (a PM decision, 2026-11-27): day, month and time in the current year ("27/11, 03:18" in pt-PT, "Nov 27, 3:18 AM" in English), day, month and year without the time in any other ("27/11/2025"), with no "Updated" word (`formatShortDateTime` in `src/lib/format.ts`, from `Intl.DateTimeFormat`). It is a `time` element: the full text ("Updated 27/11/2026, 03:18", the wording of the note page) is its `title` on hover and a visually hidden copy, while the short text is `aria-hidden`, so a screen reader reads the full text once. On a 390 px phone a normal folder name is not cut; a very long one is, and the date never. Other pages keep their dates. On a 390 px phone a row is about 68 px (two-line titles about 90), so eight notes take less than one screen. A note that is a favourite and recent appears in both sections. The rows are drawn only here: search results, a folder's page and the recycle bin have their own lists.
- **No favourites.** The Favourites section is always there; with none it says "No favourites yet. To mark a note, press the star under its title, or the star of a note under Recent."

### Favourites

- **Marking.** A star in the note's action row, right after "Edit" (first when the person cannot edit), marks the note and unmarks it. It is a toggle button: its accessible name is "Favourite" ("Favorito"), `aria-pressed` tells its state, and only the icon shows it: a filled navy star when pressed, the star's outline when not. The frame is the same in both states, the ghost icon button of the other actions, with no outline or fill of its own (`data-toggle="icon"`, a PM decision of 2026-11-27, so the checked and unchecked stars never look like two different controls). The same holds on the cards of Home. On a card of Home the name carries the note's name ("Favourite: Obras"), since a page holds several stars.
- **Like the other actions.** A ui-sdk Tooltip with the same words as the name, on hover and keyboard focus, and on a long press on a touch screen without running it. 44 px targets on a phone: the eight actions of a note fit a 390 px screen in one row because the gap between them starts at 640 px.
- **Without scripts.** Each star is a form post (`?/favourite` on the note page and on `/notes`, with `use:enhance` when scripts run), so it works before and without hydration.
- **Per person.** Favourites belong to the person who marks them. In a shared folder or a team space, the owner, each recipient and each member have their own, and none sees the others'.
- **Order.** By the note's name, then its path, whatever order the person chose for the sidebar's tree ([decision 0163](../decisions/0163-the-order-of-the-sidebar-is-saved-on-the-account.md)).
- **Access.** A person only ever sees, marks or unmarks favourites of notes they can read now: their own notes, and the notes of the shared folders they accepted and of their team space, without the owner's private sub-folders. A note they cannot read answers as if it did not exist, so no title leaks. A revoked or removed share, leaving the team or being removed from it also deletes their favourites in that folder, so sharing it again starts with none. A folder made private hides them until it is not private again.
- **The note's life.** A favourite follows the note through renames and moves, of the note or of its folder. A note in the recycle bin leaves the favourites; restored, it comes back, also at `<name> (restored).md`. Deleted for good, its favourites go. A new note at the path of a deleted one is not a favourite. A note the owner moves out of a shared folder leaves the recipients' favourites, and comes back if it returns.
- **Accounts.** Favourites are deleted with the person's account, and every person's favourites of a note go when its owner's account goes.
- **Assistants.** Assistants do not read or mark favourites ([decision 0109](../decisions/0109-assistants-do-not-manage-favourites.md)). The connector has no favourite tools and its tools do not show favourites.
- **Export and import.** The markdown export does not include favourites, and an import does not create any ([export and import](export-import.md)).

## Open questions

- A different order for favourites (by when they were marked, or by hand).

## Related

- [Notes and folders](notes-and-folders.md)
- [Folder sharing](folder-sharing.md)
- [Teams](teams.md)
- [Versions and activity](versions-and-activity.md)
- [Export and import](export-import.md)
- [Decision 0064](../decisions/0064-favourites-per-person-follow-the-note.md)
- [Decision 0063](../decisions/0063-the-notebook-view-and-its-sidebar.md)
