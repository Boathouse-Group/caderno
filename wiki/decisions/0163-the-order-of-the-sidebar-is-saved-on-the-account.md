---
date: 2026-12-13
origin: product owner (issue #100, and a review of its first version), details by engineering
status: accepted
---

# 0163 The order of the sidebar is saved on the account

## Context

The sidebar's tree had one order, by name, compared as plain text of the locale the code ran in: "10" came before "2", and the server and a browser could differ. People who come back to what they changed last had only the Recent section of the start page ([#100](https://github.com/Boathouse-Group/caderno/issues/100)).

The owner reviewed a first version with one choice, the order, and its button at the end of the Home row. He asked for a second choice, where the folders go, because the folders always came above the notes. He also asked for the button beside the search, because people do not notice it in the Home row. He then asked for a third order, by creation date.

## Decision

- **Two choices, each independent of the other**, in one menu: the order (by name, A to Z, by last change, newest first, or by creation date, newest first) and where the folders go (before the notes, after them, or mixed with them). By name with the folders first is the default. Both apply at every level of the tree. The menu names the orders "Name", "Last change" and "Creation date" ("Nome", "Última alteração", "Data de criação"), without the direction, since each has only one.
- **By name** is one collator for the server and every browser: `Intl.Collator('en', { numeric: true })` (`src/lib/notes/order.ts`). A letter with an accent sorts beside its base letter, and numbers sort by their value. The locale is fixed and does not follow the language of the page. Names the collator holds equal ("2" and "02") go by path, a folder before a note.
- **By last change** uses the note's `updated_at`, the time the note page shows, and **by creation date** its `created_at`. Both follow one rule: a folder's time is the newest of the notes inside it, at any depth. Folders without notes and built-in skills have no time, and come last, by name. Equal times go by name, a folder before a note.
- **A note is created once.** `created_at` is set when its row is inserted, and no later write touches it: an edit, a rename, a move, a change of its folder's name and a restore from the recycle bin keep it. An imported note has the date of the import, because the zip says nothing else the app reads, and a note that an import replaces keeps its own. A note written where a deleted one was is a new note.
- **Folders mixed with the notes** are in one list with them, by the same key: the name, or the time of the order. Shared folders, the team space and the root Skills folder are folders like the others in every position, with the times of the notes the person can see in them. Home, "Shared with me" and "Recycle bin" are not part of the tree and stay where they are.
- **One list per level.** `buildTree` gives each folder its contents in their final order, and `NoteTree` draws that list. So the order in the page is the order on screen, for the keyboard and for screen readers.
- **The choices are on the account**, one row per person in a table of its own, `notebook_preference` (migration `0032`, and `0033` for the position of the folders, a column with a default). No row means the defaults, and so does a value the running release does not know. The row goes with the account.
- **A save carries only the choice the person made**, and the server changes only its column. A screen can be older than the account, so a save of both would put back a choice made on another device.
- **One time per note is sent, and only in an order by time**: the last change or the creation date, whichever the order uses (`ORDER_TIME`, the `time` option of `listNotePaths`), in one field, `time`. By name, the layout's data holds only the paths, as before. The position of the folders adds only its own value.
- **The check marks follow the list.** A choice posts to the `order` action of `/notes`, and the sidebar loads again when the save answers. Until then, and when the save fails, the menu shows what the list has. A failure says "Something went wrong. Try again." above the tree, until the next choice (also of one in use), a new order on screen or another page. A choice made while no save runs is always posted, also when it is the one on screen: the save is an idempotent upsert, and the screen can be older than the account (a lost answer, or a reload that returned without applying its data).
- **One save at a time.** The choices made while a save runs are kept, the last of each kind. When that save ends well, one post carries those that differ from what it sent, if any. When it fails, one post carries all of them and the choice that failed, unless a newer one of its kind replaced it. So when the next post takes the failure message away at once, it also tries the lost choice again. With nothing kept, a failed save is not repeated, and the message stays.
- **The button is beside the search**, at the end of its row: at the top of the folders card from 1024 px, and at the top of the panel on a phone. It is as tall as the search field, with the frame of a secondary button. From 1024 px it stays in view while the list scrolls, and so does the message of a failed save. On a phone the panel scrolls with the page.
- **Another open tab or device follows** at its next check: both choices are part of the stamp ([decision 0118](0118-the-notes-view-refreshes-itself.md)).
- Only the sidebar's tree has these choices. Favourites, recent notes, the folder page and search keep their orders.

## Consequences

- In the order by last change, a note that an assistant or another person changes moves up while the person looks at the list, at the next check. With the folders mixed, its folder moves among the notes too. By creation date, an edit moves nothing, and only a note that appears or goes away does.
- The layout's data grows by the time of each note for the people who choose an order by time. Measured by last change; the creation date is the same one time per note. For 5,000 notes with long paths it goes from 916 to 1,062 KB raw and from 109 to 162 KB with Brotli. By name, nothing is added to each note.
- The migrations only add a table and a column with a default, so the previous release runs on the new schema and shows the tree by name with the folders first. A row written without the position of the folders reads as folders first. The order by creation date needs no migration: `note_order` is text, and a release that does not know a value reads it as by name.
- The search row is drawn twice, one for each layout, so the button is too. Only one of the two shows at any width.
- A known limit: the two buttons have separate queues, so a change of width during a save can let two saves run at the same time, and the last one to reach the server stays.
- Another known limit: a choice that waits for a running save is lost when the person leaves the notebook view before that save ends.
- The search field is 56 px narrower. The button needs scripts, and it is hidden where the browser has none: the field then takes the whole row, and the saved order still applies.
- The markdown export holds notes, not preferences, so the order is not in it.

## Alternatives considered

- **A cookie, as the sidebar's width.** The width suits one screen, and the order is how the person thinks of their notes on all of them. The issue asks for the same order on every device.
- **A column on the account's row.** That table belongs to the sign-in library. Rejected.
- **One list with every pair of choices** as one item, nine in all. It is longer to read, and a save of a pair would overwrite the half the person did not choose. Rejected.
- **Both choices in every save.** Simpler for the queue, but a stale screen would undo a choice of another device. Rejected.
- **The CSS `order` property for the position of the folders.** The Tab key and screen readers would follow another order than the screen. Rejected.
- **The order of the page's language.** Both languages of the site sort the same way, and one fixed locale cannot differ between the server and a browser.
- **Sorting in the database.** The tree needs the folders' times, which come from the notes inside them, and the shared folders come from other owners. `buildTree` has all of them already.
- **The button in the Home row.** It did not touch the search, but people did not notice it there. Rejected by the owner.

## Related

- [Decision 0162: the width of the sidebar](0162-the-person-sets-the-width-of-the-sidebar.md)
- [Notes and folders](../features/notes-and-folders.md)
- [Design system](../features/design-system.md)
- [Architecture overview](../architecture/overview.md)
