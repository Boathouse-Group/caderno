---
date: 2026-11-30
origin: product owner (issue #45, 2026-11-30), details by engineering
status: accepted
---

# 0118 The notes view refreshes itself

## Context

With the notes tab open, what an assistant (or another person in a share or a team space) added or changed did not show until the person reloaded the page: not in the tree, not in the lists, not in the open note. Issue [#45](https://github.com/Boathouse-Group/caderno/issues/45) asks for a refresh that is cheap, never overwrites an edit in progress and uses the existing version conflict ([MCP connector](../features/mcp-connector.md), optimistic concurrency).

## Decision

- **When.** The page checks at once when the tab becomes visible (`visibilitychange`) or gets focus, and every 30 s while it is visible. The timer stops while the tab is hidden, and no check runs while a dialog is open or a form post is pending. Without JavaScript nothing changes. Why 30 s: coming back to the tab already refreshes at once, so the interval only serves someone who watches the page without touching it, and 30 s keeps it to 2 cheap checks a minute per tab.
- **The cheap check.** `GET /notes-stamp` returns a stamp of what the person can see, from one query for the mounts and two for the numbers, run together: for the own notebook, the newest `updated_at` and the counts of live notes and of folders; for each accepted share and the team space, the same numbers limited to the mount's folder and outside the owner's private folders; and the id, name and access of each mount. Two sums make it independent of server clocks: the notes' versions and a hash of the folders' paths and marks. Three more hashes cover what `/notes` and the recycle bin list: the person's favourites, counted only through the notes of that part they can see; the notes in their own recycle bin (so a delete, a restore and a purge all move it); and the shares waiting for their answer, as "Shared with me" lists them (a folder made private is no longer counted). The page calls `invalidate` on the layout's dependency key (`app:notebook`) only when the stamp changes; the layout returns the stamp it loaded with.
- **The stamp comes before the data.** Each request takes the stamp once (`requestStamp`, kept for that request's `locals`), and the layout and every page load that reloads with it (`/notes`, the folder page, search and the recycle bin) await it before they read. What the page shows is therefore never older than the stamp it holds: a write that lands while a load runs either shows in the data or leaves the stamp behind, and then the next check reloads once more. Reading the stamp alongside the lists could give old lists with a new stamp, which no later check would ever reload.
- **The scope rule.** The stamp never reflects anything outside what the person can see: a recipient never learns when the owner writes outside the share or in a private folder inside it, and a member never learns about the team account's other folders.
- **The edit rule.** During an edit the refresh never touches the editor: only the tree and the lists reload. The note page's load depends on its own key (`app:note`) and not on the layout's, and it does not call `parent()`; its edit form sits below the top of the page data, so superForm never replaces `$form` when the page updates. Every page that reloads with the stamp keeps what the person is typing the same way: the folder page's share form sits below the top of its data too (`share.form`), and the search box follows the search only when the search itself changes. The other pages of the view hold no field fed by their data. With `?note=` the endpoint also returns the id and the current version of the note at the open note's path (`noteVersionAt`): during an edit, a version other than the form's `expectedVersion` shows the existing conflict alert at once, with its Reload button, and saving still gets the existing conflict. When not editing, a new id or a new version invalidates `app:note` and the note renders again with the new content. A note moved or deleted elsewhere (no longer at that path for the person) shows "This note was moved or deleted somewhere else." with "Go to your notes", instead of a 404. During an edit another id at the path counts as gone too, even at the same version: an assistant that moves `Plan` (version 1) away and writes a new `Plan` leaves a new note at version 1. The edit form carries the note's id, and `writeNote` answers a save whose id is not the note's at that path with the existing conflict, as for a version conflict, so it never overwrites the new note. Assistants send no id, so the connector is unchanged.
- **Assistants.** No change.
- **Measured.** On a notebook of 5,000 notes and 330 folders in the test database, one aggregate runs in under 1 ms (0.7 ms for the own notebook, 0.6 ms for a share with a private sub-folder) and the whole stamp takes about 2 ms for the owner and 4 ms for a recipient with one share, round trips included. No index was added.

## Consequences

- An open tab costs 2 requests a minute while visible, each a few milliseconds of database time, and nothing while hidden.
- Pages that list notes (`/notes`, the folder page, search and the recycle bin) depend on `app:notebook` too, so they reload with the tree. "Shared with me" does not, so the skills a person reads before accepting never change under their eyes.
- A folder page whose folder was moved or deleted elsewhere shows the not-found page at the next check, as a reload would.
- The checks start a new database aggregate per mount; a person with many shares pays one small aggregate each.
- Each load of the view waits for the stamp, a few milliseconds, before its own reads, and a write during a load can cost one extra reload at the next check.

## Alternatives considered

- **Server-sent events or a WebSocket.** Instant, but a long-lived connection per tab, a notification path from every writer, and more to run behind the hosted proxy. Not needed for the goal.
- **Reloading the whole page data on a timer.** Simple, but it costs the full tree and lists every time and rebinds the editor's form.
- **A shorter interval.** Returning to the tab already refreshes at once; more frequent checks only add load.
- **The newest `updated_at` and the counts alone.** A write from a server whose clock lags, or a folder rename, could leave both unchanged; the two sums close that gap for the same scan.

## Related

- [Notes and folders](../features/notes-and-folders.md)
- [Folder sharing](../features/folder-sharing.md)
- [Teams](../features/teams.md)
- [MCP connector](../features/mcp-connector.md)
- [Architecture overview](../architecture/overview.md)
