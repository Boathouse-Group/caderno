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

**One advisory lock per owner, with two modes** (`lockOwnerFolders`, `src/lib/server/sharing/lock.ts`). It is a transaction-level PostgreSQL lock with the key 7100403 and a hash of the owner's id. The owner is the owner of the notebook, also when a recipient of a share or a member of a team acts.

| Mode      | Who takes it                                                          | When                                                                                                   |
| --------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Exclusive | `renameFolder` (a rename and a move), `deleteFolder`, `createShare`   | First statement of the transaction                                                                     |
| Shared    | `moveNote`, `createFolder`, `createTemplateNotes`, `restoreFromTrash` | First statement of the transaction                                                                     |
| Shared    | `restoreTeamTrash`                                                    | After one read without a lock, which finds the owner of the space, and before the lock on the team row |
| Shared    | `writeNote`, only for a path that has no live note                    | First statement of the transaction                                                                     |

- **The lock comes before every row lock.** The holder of the exclusive lock waits for row locks. An operation that held a row and then waited for this lock could make a circle.
- **Everything that the operation decides on is read after the lock.** In READ COMMITTED each statement sees what is committed when it starts, so the folder flags, the path checks, the limits and the membership of a team are those of now.
- **The scope of the caller is the exception**, because it is read before the transaction. A connection limited to some folders, and a person in a shared folder, can wait while the owner gives that folder a new name. So a new note, a note move and a new folder check after the lock that the folder which gives the access still has its row, and answer `not_found` when it does not (`assertScopeFolderStays`). Without this check the person could make the old folder again in the owner's notebook, outside the share.
- **A change of the text of a note never takes the lock.** `writeNote` knows from the note's turn if the path had a live note. When that note is gone by the time of the transaction, the turn starts again, and then the write takes the lock as a new note does.
- **`createShare` uses the same key.** A share and a folder delete then run one after the other too: the share of a folder that is gone answers "Unknown folder", and the delete of a folder that was just shared is refused. With a second key, a rename would take two locks in a fixed order, and the only gain would be that a new note does not wait for a new share, which is short and rare.

## Consequences

- No live note and no folder stays without its folder rows, whatever runs at the same moment and in however many processes. `src/lib/server/notes/folder-lock.spec.ts` proves each pair in both orders, with the second operation in a second copy of the app's modules, which has its own database connections and its own turns.
- New notes, note moves, restores and new folders of one owner still run side by side.
- They wait while a folder of the same owner is deleted or renamed, and the folder operation waits for those under way. Each one that waits keeps a database connection. Other owners do not wait, apart from two owners whose ids give the same key.
- A note that arrives just before a folder delete goes to the recycle bin with the folder. A note that arrives just after it makes the folder again, as a new one.
- A new operation that calls `ensureFolders`, or that takes a folder row away, must take this lock first.
- When a team admin makes an earlier version of a note current, the team row is locked before the note, and this lock is not taken. In another process, a change or a delete of the same note at the same moment can still end that restore in a deadlock, which PostgreSQL stops: one of the two fails and can be tried again.
- A change of a folder's marks (private, protected) does not take the lock. A new share and a change of its parent folder to private at the same moment can still both pass ([#59](https://github.com/Boathouse-Group/caderno/issues/59)).

## Alternatives considered

- **Hold the folder rows (`FOR KEY SHARE`) and take the exclusive lock in every operation.** It is correct, but the moves and restores of one owner then run one after the other. Rejected.
- **Make the delete look for new notes again before its commit.** It cannot see a note that another transaction has not committed yet. Rejected.
- **A foreign key from a note to its folder row.** The database would refuse the orphan, but a path is the identity of a place in the notebook, so each write, move and rename would have to keep the key too, with a migration of every note. Rejected.
- **SERIALIZABLE transactions for these operations.** The database finds the conflict, and then each operation must be able to run again from the start. Rejected, because a lock gives the same result with no repeat.

## Related

- [Notes and folders](../features/notes-and-folders.md)
- [Folder sharing](../features/folder-sharing.md)
- [Teams](../features/teams.md)
- [Architecture overview](../architecture/overview.md)
