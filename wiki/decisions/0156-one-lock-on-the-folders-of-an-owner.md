---
date: 2026-12-12
origin: engineering (2026-12-12)
status: accepted
---

# 0156 One lock on the folders of an owner

Closes the known limit of [decision 0153](0153-the-connector-deletes-folders.md): a note written into a folder at the moment of its delete.

## Context

A live note must have a folder row for each folder above it. Three operations take such rows away from a path: a folder delete, a folder rename and a folder move. Others put a live note or a new folder at a path, and make the rows that are missing (`ensureFolders`): a new note, a note move, a restore from the recycle bin, the starter notes and a new folder.

Nothing made the two kinds wait for each other. `ensureFolders` found the row of the folder and made nothing, the delete did not see the new note, and both committed. The note stayed live with no folder row ([#145](https://github.com/Boathouse-Group/caderno/issues/145)). A new sub-folder could stay without its parent in the same way, and a rename had the same gap as a delete.

Locks on the folder rows were tried. They made a deadlock possible (a move locks the note first, a delete locks the folder first), and the lock that removed the deadlock made all moves and restores of one owner run one after the other.

The app can run as more than one process ([decision 0152](0152-the-app-runs-more-than-one-process.md)), so the note turns in memory cannot close the gap.

## Decision

**One advisory lock per owner, with two modes.** It is a transaction-level PostgreSQL lock with the key 7100403 and a hash of the owner's id. The owner is the owner of the notebook, also when a recipient of a share or a member of a team acts.

| Mode      | Who takes it                                                                                                                                |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Exclusive | `renameFolder` (a rename and a move), `deleteFolder`, `createShare`                                                                         |
| Shared    | `moveNote`, `createFolder`, `createTemplateNotes`, `restoreFromTrash`, `restoreTeamTrash`, and `writeNote` for a path that has no live note |

**One function takes it.** `inOwnerFolders(ownerId, mode, change)` in `src/lib/server/sharing/lock.ts` waits for the lock, opens the transaction, takes the lock in its first statement and runs the change. No other code takes the lock, so no caller can take it after a row lock.

- **The lock comes before every row lock.** The holder of the exclusive lock waits for row locks. An operation that held a row and then waited for this lock could make a circle. `restoreTeamTrash` finds the owner of the space with a read before the transaction, and locks the team row after the lock.
- **Everything that the operation decides on is read after the lock.** In READ COMMITTED each statement sees what is committed when it starts, so the folder flags, the path checks, the limits and the membership of a team are those of now.
- **The scope of the caller is the exception**, because it is read before the transaction. A connection limited to some folders, and a person in a shared folder, can wait while the owner gives that folder a new name. So a new note, a note move and a new folder check after the lock that the folder which gives the access still has its row, and answer `not_found` when it does not (`assertScopeFolderStays`). Without this check the person could make the old folder again in the owner's notebook, outside the share.
- **A change of the text of a note does not need the lock.** `writeNote` knows from the note's turn if the path had a live note. When that note is gone by the time of the transaction, the turn starts again, and then the write takes the lock as a new note does. The third and last attempt of a turn checks no key, so a write that comes to it takes the lock also when the note exists. `edit_note`, the restore of a version and a note delete never take it.
- **`createShare` uses the same key.** A share and a folder delete then run one after the other too: the share of a folder that is gone answers "Unknown folder", and the delete of a folder that was just shared is refused. With a second key, a rename would take two locks in a fixed order, and the only gain would be that a new note does not wait for a new share, which is short and rare.

**A change that waits holds no database connection.** Each process has a pool of 10 connections, and every reader of that process uses the same pool. A rename of 1,000 notes takes some seconds, and with a wait inside the transaction 12 new notes of the same owner stopped the reads of every person for that time.

- **In the process, the changes of a key stand in a line** (first in, first out), before their transaction opens. Shared changes that follow each other go in together. An exclusive one goes in alone.
- **Across processes, a shared change tries the lock** (`pg_try_advisory_xact_lock_shared`). When the try fails, the transaction ends, the change waits outside it (16 ms at first, 250 ms at most, with a random part) and tries again.
- **An exclusive change waits in PostgreSQL**, which is one connection per key and process, because the line lets in one at a time. PostgreSQL refuses a try when a session already waits for a mode that conflicts, so from that moment the new shared changes of every process wait, and the exclusive one gets its turn.
- **The wait has a limit of 60 seconds in all**, the same as the note turns. Then the change fails with `busy` and the text of the turns, nothing is changed, and its place in the line is free. The exclusive wait uses `lock_timeout` for that one statement. The rest of the transaction has no lock timeout, as before: it waits only for the rows of changes that are under way.
- **The line comes after the note turns and never around them.** A change enters its turn, then the line, then the transaction. What runs under the lock waits for no turn, so the two never wait for each other.

## Consequences

- When every process has this release, no live note and no folder stays without its folder rows because of two operations at the same moment. `src/lib/server/notes/folder-lock.spec.ts` proves each pair in both orders, with the second operation in a second copy of the app's modules, which has its own database connections and its own turns.
- **During a rolling deploy the old gap stays open** until the last process of the old release stops: an old process writes notes and deletes folders without the lock. Its renames and new shares do take the same key, so they wait correctly for the new processes, with a connection held as before.
- New notes, note moves, restores and new folders of one owner still run side by side.
- They wait while a folder of the same owner is deleted or renamed, and the folder operation waits for those under way. The changes of another owner do not wait, unless the two ids give the same key (one chance in about 4,300 million for a pair).
- Measured on the development server, with a rename of 1,000 notes and 12 new notes in another folder of the same owner, in one process. The longest read by another person was 2.6 s before and 0.07 to 0.14 s after. With a link in every note it was 4.8 s before and 0.03 to 0.06 s after. The median after is 0.7 ms.
- A note that arrives just before a folder delete goes to the recycle bin with the folder. When the delete is for an empty folder only (`delete_folder` without `recursive`), it is refused, because the folder is not empty. A note that arrives just after the delete makes the folder again, as a new one.
- A new operation that calls `ensureFolders`, or that takes a folder row away, must run in `inOwnerFolders`.
- The sharing form of a folder can now answer `busy`, with the text that the other folder forms have.
- The row of a team is locked with `FOR NO KEY UPDATE`, not `FOR UPDATE`. Two administration actions still wait for each other, and the audit row of a note change, which only refers to the team, does not wait. With `FOR UPDATE`, a restore by an admin held that row and waited for a note or a folder row, while the holder of that one waited to write its audit row: PostgreSQL stopped one of the two.
- A change of a folder's marks (private, protected) does not take the lock. A new share and a change of its parent folder to private at the same moment can still both pass ([#59](https://github.com/Boathouse-Group/caderno/issues/59)).

## Alternatives considered

- **Hold the folder rows (`FOR KEY SHARE`) and take the exclusive lock in every operation.** It is correct, but the moves and restores of one owner then run one after the other. Rejected.
- **Wait for the lock inside the transaction, with a larger pool.** Each waiting change still takes a connection that a reader needs, and a person's assistants can make as many changes as they like. Rejected.
- **Try the exclusive lock too, with no wait in PostgreSQL.** While shared changes keep coming, a try can fail every time, so a rename would never run. Rejected.
- **A session lock on a pool of its own**, as the calls to Stripe use. A session lock must be released by hand, and the changes of all owners would share the few connections of that pool. Rejected.
- **Make the delete look for new notes again before its commit.** It cannot see a note that another transaction has not committed yet. Rejected.
- **A foreign key from a note to its folder row.** The database would refuse the orphan, but a path is the identity of a place in the notebook, so each write, move and rename would have to keep the key too, with a migration of every note. Rejected.
- **SERIALIZABLE transactions for these operations.** The database finds the conflict, and then each operation must be able to run again from the start. Rejected, because a lock gives the same result with no repeat.

## Related

- [Notes and folders](../features/notes-and-folders.md)
- [Folder sharing](../features/folder-sharing.md)
- [Teams](../features/teams.md)
- [Architecture overview](../architecture/overview.md)
