---
date: 2026-12-13
origin: engineering (2026-12-13)
status: accepted
---

# 0158 A change reads the access after its last wait

## Context

A change of a note can wait three times: for its turn in the process ([decision 0138](0138-notes-are-parsed-in-a-worker-too.md)), for the lock on the folders ([decision 0156](0156-one-lock-on-the-folders-of-an-owner.md)), and for rows that another process holds. The scope of a request is read when the request starts. The caller can lose its access during a wait: a share ends, a person leaves a team, a connection is revoked, an account is suspended.

## Decision

**A change takes its locks first. Then it reads the access, and it decides on that.** The rule is the same for every operation that changes a note or a folder.

- **The text of a note.** An edit, a write, a delete and the links fix lock the row of the note. Then they read the scope (`scopeNow`) and the marks of the folders (`lockNoteAt` in the notes service). An edit of a section reads them twice: at the start of its turn, before the parse of its headings, and with the row locked.
- **A note move, a folder rename and a folder delete** lock all the rows they wait for at the start: the folder with the folders below it, then the notes of their turn in the order of their ids. These are the notes that move and the notes the caller sees with a link that the move can rewrite. A folder rename leaves links by the bare name alone, and a move inside a share does too, so neither takes a note that has only such links. Then they read the scope.
- **A new note and a new folder** read the scope after the lock on the folders. A new note looks for a note at its path before that read.
- **A restore, a delete from the recycle bin, a mark on a note or a folder, the starter notes and a new share** belong to the person who acts on the site. They read whether the account is suspended. A restore in a team space reads the role with the team's rows locked ([teams](../features/teams.md)), and the end of the trial after its last wait.
- **A suspended account is part of the access.** The refusal is `forbidden` with the reason `suspended` (`assertNotSuspended` in `src/lib/server/admin/suspension.ts`). An assistant reads the words of the connector's 403. The site leads to the notice (`noticeWhenSuspended`), the answer the request hook gives. An import stops at that refusal and keeps the notes before it. The account is the one of the person who acts. The suspension of an owner does not stop the people the folder is shared with ([decision 0090](0090-a-suspended-account-signs-in-and-only-exports.md)).
- **The answer for a lost access** is the one of a new request, in the codes and words of decision 0156. It comes before any other answer about the note, such as a version conflict, and names paths as the caller sees them.

**The read of the access locks nothing.** It is the last step before the decision, so it adds no lock and no circle of waits.

## Consequences

- `src/lib/server/notes/folder-lock.spec.ts` takes the access away while an operation waits. Each way to lose it is tested where it applies to that operation: every way for the changes of a note, the moves and the folder changes, the suspension for the operations that only the person on the site has, and the end of the trial for the restores of a team space.
- The same file runs the changes of a note, the moves and the folder changes with the access kept, for a connection that writes in a shared folder, and the links fix for a member of a team.
- `src/routes/suspended/changes.spec.ts` posts each form of the site that changes a note or a folder for a suspended person, and expects the notice and no change.
- Two moves in two processes, of notes that link to each other, lock the same notes in the same order. They run one after the other and end in no deadlock.
- A change of a note that a move takes waits until the move ends, in the same process and in another one. A rename of a folder with 1,000 notes takes about 2.7 s on the development server, and an edit of a note whose link it rewrites waits for that time. An edit of a note that links to the folder's notes only by the bare name does not wait: 26 ms, and 16 ms with no rename under way (medians of 5).
- A move of one note takes the notes that link to it by the bare name, and leaves those links alone when another note has the same name.
- The read costs an edit or a delete at most 0.2 ms for the person in their own notebook, 0.4 to 1.0 ms for a connection in its own notebook, 0.9 to 2.0 ms for a person in a mount and 1.1 to 2.2 ms for a connection in a mount. An edit takes 15 to 18 ms with its parse. These are medians of 200 edits and 40 deletes on the development server, in two runs.
- **An access that ends after the read does not stop the change.** The change then counts as the earlier of the two. The time from the read to the commit is some milliseconds, or the length of a long rename, with no wait for a turn, for the lock on the folders or for the row of a note, except in these cases:
  - A new path can meet the same new folder or note in a transaction of another process, and waits for its end. That transaction has its own locks by then, so it is short.
  - The version of a note refers to the row of the person who acts. The deletion of that person's account holds this row. When the deletion succeeds, the change fails. When it is refused, the change goes on.
  - A change that takes its turn for the third and last time checks no key. A note that came into it after the read of its keys is locked later.

## Alternatives considered

- **Lock the rows of the connection, the share and the membership until the commit.** Nothing could then change between the read and the commit. But the end of a share would wait for each change under way, and each of those tables would come into the order of the locks. Rejected.
- **Read the access as the last statement of the transaction.** It covers the wait for a new path. But a rename or a delete changes the paths and the folders that the scope is made of, so the two reads differ with no loss. The change would answer with what it found before the second read. Rejected.
- **Read the access a second time only when the change waited.** Nothing tells a change that it waited for a row, and the read costs little. Rejected.

## Related

- [Notes and folders](../features/notes-and-folders.md)
- [Folder sharing](../features/folder-sharing.md)
- [Connections and OAuth](../features/connections-and-oauth.md)
- [Admin tab](../features/admin.md)
- [Export and import](../features/export-import.md)
- [Architecture overview](../architecture/overview.md)
