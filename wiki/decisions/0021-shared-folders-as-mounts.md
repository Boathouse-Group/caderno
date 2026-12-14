---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0021 Shared folders appear as `@<name>` mounts

[Decision 0164](0164-a-shared-folder-has-a-place-in-the-recipients-folders.md) extends it: the recipient can have a share in one of their own folders, and then its path has no `@`. Since [decision 0165](0165-a-share-follows-the-name-its-owner-gives-the-folder.md) the name follows the one its owner gives the folder.

## Context

With folder sharing (option A, [decision 0007](0007-folder-sharing-option-a.md)) a recipient works in notes that live in someone else's notebook. Their assistant needs paths it can read, list, search and write with the same tools as for its own notes, and those paths must never collide with the recipient's own folders.

## Decision

- A shared folder appears in the recipient's workspace as `@<name>/…`, where `<name>` is the folder's own name, or `<name> (<owner>)` when two shares would clash. Own paths can never start with `@`, so the two spaces never overlap.
- One module (`src/lib/server/notes/workspace.ts`) exposes the same functions as the notes service and translates `@<name>/rest` to the owner's real path and back. Inside a share it acts with a derived scope: the owner's notebook, limited to the shared folder, with the recipient recorded as author, private sub-folders hidden and protected ones read-only.
- The MCP tools, the session start and the site pages call the workspace module; nothing else knows about shares.

## Consequences

- The recipient's assistant needs no new tools: `@Restaurant/Plan.md` works everywhere.
- A connection or token limited to some folders can include whole shares (by the owner's folder id), not sub-folders of a share.
- Links inside a shared folder resolve within it; links to the owner's other notes look missing to the recipient.

## Alternatives considered

- **A localised "Shared with me/…" prefix.** Readable, but the path changes with the interface language, and an own folder with that name would collide.
- **Separate tools for shared notes.** More tools for every assistant to learn, and skills written for one space would not work in the other.
- **Copying shared notes into the recipient's notebook.** Breaks the single owner and every edit would need syncing.

## Related

- [Folder sharing](../features/folder-sharing.md)
- [MCP connector](../features/mcp-connector.md)
- [Decision 0050](0050-share-acceptance-as-built.md): since decision 0049 a share becomes a mount only once the recipient accepts it.
