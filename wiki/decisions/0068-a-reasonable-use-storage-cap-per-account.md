---
date: 2026-11-27
origin: product owner (2026-11-27), details by engineering
status: accepted
---

# 0068 A reasonable-use storage cap per account

## Context

Plans without a note limit have no bound on how much text one account stores: the 256 KB cap bounds each note ([decision 0042](0042-a-byte-cap-per-note.md)), not their number. The owner decided against a total cap visible in the product. The hosted service needs a guard against abuse that a normal account never meets, and the terms need to say it exists.

## Decision

- **Configuration.** An optional `storageBytes` per plan in the plans configuration (`PLANS_CONFIG`), in bytes. Absent or `null`, the cap is off, which is the default. The value lives only in the hosted configuration; `config/plans.example.json` shows a placeholder and `config/plans.e2e.json` leaves it off. A self-hosted install has no `PLANS_CONFIG`, so the cap does not exist there.
- **What counts.** The bytes of UTF-8 text of every note the account owns: live notes, notes in the recycle bin, and starter-vault notes. Versions do not count: nobody can remove them, so an account over the cap could never get back under it. Notes a recipient writes in a shared folder count for the folder's owner, as for the note limit. The team space counts for its own account ([decision 0027](0027-team-space-owned-by-its-own-account.md)), never for its members or admins.
- **How it is computed.** An indexed sum: `note.size_bytes` is a stored generated column (`octet_length(content)`, migration `0015`), and the index `note_owner_size_idx` on `(owner_id, size_bytes)` lets PostgreSQL sum one owner's notes from the index. There is no running total to keep in step. When no plan has a cap, writes run no extra query; when one has, only a write that adds bytes reads the plan and the sum.
- **What "grow" means.** A write is refused when it adds bytes and the total after it would be above the cap. A new note is refused when it would take the total above the cap, and also once the total has reached the cap, even an empty note. A write that keeps or reduces the size always passes, at or above the cap.
- **What is refused.** New notes (connector, site, shares and team space, skills, starter vaults), edits and full rewrites that make a note longer, restoring a longer version, an import (it stops at the first file that does not fit and keeps what it imported), and a move or folder rename whose link rewrites make a note longer. There are no uploads ([decision 0005](0005-no-attachments-text-visuals.md)).
- **What keeps working.** Reading, search, export, edits that do not make a note longer, deleting, moving without longer links, restoring from the recycle bin (the note already counts), and deleting for good from the recycle bin, which is the only action that frees space.
- **Messages.** The connector answers a tool error `storage_full` with: "This notebook has reached the storage limit of the service. Existing notes can still be read, exported and changed in ways that do not make them longer; ask the person to delete notes and remove them from the recycle bin for good before adding more." The site says the notebook is full, what still works, and to delete notes and then delete them for good in the recycle bin; in a share or the team space, that the notebook the folder belongs to is full. No message names the cap. `StorageFullError` is a `NoteError` and not a `LimitError`, so no page shows it as the note limit.
- **Concurrency.** The check runs inside the write's transaction, like the note limit, and takes no lock on the account. Two writes at the same moment can each pass and together go over the cap by at most one note's worth of text each.
- **Terms.** The terms draft says every plan is for reasonable use and that the service may limit an account with an abnormal volume of content, which keeps reading, editing and exporting.

## Consequences

- Deleting a note does not free space until it leaves the recycle bin for good. The site's message says so.
- The plan page and the pricing page do not mention the cap.
- A recipient with write access can fill the owner's notebook, as with the note limit.
- The checks of an import, a starter vault and the skills forms handle the new code; any new write path must handle `storage_full` as well.

## Alternatives considered

- **A running total on the account.** Cheaper to read, but every write path, the recycle bin and account deletion would have to keep it right, and a missed path drifts for good.
- **Counting versions.** Closer to the real storage, but versions cannot be removed, so an account at the cap could never get back under it.
- **Leaving the recycle bin out**, as the note limit does. Deleting and writing again would then grow storage without bound.
- **One cap for every account, outside the plans.** Simpler, but the team space holds the work of many people on one account.
