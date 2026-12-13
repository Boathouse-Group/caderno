---
date: 2026-12-13
origin: product owner (issue #100), details by engineering
status: accepted
---

# 0163 The order of the sidebar is saved on the account

## Context

The sidebar's tree had one order, by name, compared as plain text of the locale the code ran in: "10" came before "2", and the server and a browser could differ. People who come back to what they changed last had only the Recent section of the start page ([#100](https://github.com/Boathouse-Group/caderno/issues/100)).

## Decision

- **Two orders**, chosen from a button in the first row of the sidebar's card: by name, A to Z, and by last change, newest first. By name is the default. Folders stay above notes in both.
- **By name** is one collator for the server and every browser: `Intl.Collator('en', { numeric: true })` (`src/lib/notes/order.ts`). A letter with an accent sorts beside its base letter, and numbers sort by their value. The locale is fixed and does not follow the language of the page. Names the collator holds equal ("2" and "02") go by path.
- **By last change** uses the note's `updated_at`, the time the note page shows. A folder's time is the newest of the notes inside it, at any depth. Folders without notes and built-in skills have no time, and come last, by name. Equal times go by name. Shared folders and the team space follow the same rule, with the times of the notes the person can see in them.
- **The choice is on the account**, one row per person in a table of its own, `notebook_preference` (migration `0032`). No row means by name, and so does a value the running release does not know. The row goes with the account.
- **The time of each note is sent only in the order by last change.** By name, the layout's data holds only the paths, as before.
- **The check mark follows the list.** A choice posts to the `order` action of `/notes`, and the sidebar loads again when the save answers. Until then, and when the save fails, the menu shows the order the list has. A failure says "Something went wrong. Try again." above the tree, until the next choice (also of the order in use), a new order on screen or another page. A choice made while no save runs is always posted, also when it is the order on screen: the save is an idempotent upsert, and the screen can be older than the account (a lost answer, or a reload that returned without applying its data). A choice made while a save runs is kept, and the last one is posted when that save ends, if that save failed or sent another order.
- **Another open tab or device follows** at its next check: the order is part of the stamp ([decision 0118](0118-the-notes-view-refreshes-itself.md)).
- Only the sidebar's tree has this choice. Favourites, recent notes, the folder page and search keep their orders.

## Consequences

- In the order by last change, a note that an assistant or another person changes moves up while the person looks at the list, at the next check.
- The layout's data grows by the time of each note for the people who choose it. For 5,000 notes with long paths it goes from 916 to 1,062 KB raw and from 109 to 162 KB with Brotli. By name, nothing is added to each note.
- The migration only adds a table, so the previous release runs on the new schema and shows the tree by name.
- The button needs scripts, and it is hidden where the browser has none. The saved order still applies there.
- The markdown export holds notes, not preferences, so the order is not in it.

## Alternatives considered

- **A cookie, as the sidebar's width.** The width suits one screen, and the order is how the person thinks of their notes on all of them. The issue asks for the same order on every device.
- **A column on the account's row.** That table belongs to the sign-in library. Rejected.
- **The order of the page's language.** Both languages of the site sort the same way, and one fixed locale cannot differ between the server and a browser.
- **Sorting in the database.** The tree needs the folders' times, which come from the notes inside them, and the shared folders come from other owners. `buildTree` has all of them already.

## Related

- [Decision 0162: the width of the sidebar](0162-the-person-sets-the-width-of-the-sidebar.md)
- [Notes and folders](../features/notes-and-folders.md)
- [Design system](../features/design-system.md)
- [Architecture overview](../architecture/overview.md)
