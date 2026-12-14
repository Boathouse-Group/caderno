---
date: 2026-12-14
origin: product (decision 2A of issue 98, 2026-12-14) and engineering (2026-12-14)
status: accepted
---

# 0166 The connector places shared folders

## Context

A folder that other people shared can have a place in the recipient's folders ([decision 0164](0164-a-shared-folder-has-a-place-in-the-recipients-folders.md)), and nothing offered it yet ([#98](https://github.com/Boathouse-Group/caderno/issues/98)). The connector had no tool that moves a folder of any kind.

## Decision

**A new tool, `move_folder(folder, into)`, moves only the folders that other people shared with the person.** `folder` is the path of the shared folder. `into` is the person's own folder that gets it, and an empty value is the top of the notebook, which is the default place.

- **The parameters name a folder and where it goes**, so [#162](https://github.com/Boathouse-Group/caderno/issues/162) can give the tool the person's own folders later without a new shape.
- **The path of the share does not change, only its place** ([decision 0164](0164-a-shared-folder-has-a-place-in-the-recipients-folders.md)). The reply says where the folder is now and that its path is still `@<name>`, then the notes whose links changed and one line that is the same every time. The structured result has `path`, `place` (the folder that holds the share, or null at the top) and `updatedLinks`. The reply does not give the place from before, because the connection may not see that folder. Only links by the place that the folder leaves change, to the form `@<name>/…` ([decision 0164](0164-a-shared-folder-has-a-place-in-the-recipients-folders.md)), so the first move of a folder names no notes.
- **A folder it does not move gets the reason**: a folder of the person's own, the team space, a folder inside a share or the team space.
- **What the connection cannot see answers as missing.** This holds for the folder to move and for the one that gets it: private, outside the connection or absent, the words are the same.
- **A taken name has one text for an assistant**, which says that the connection may not see what has the name. A private folder there gives the same answer as a visible one. The other way round, a new note or folder at the place of a share gets a refusal that names the share by its `@<name>`.
- **A protected folder keeps what it holds.** An assistant puts no share in one and takes none out.
- **A connection limited to some folders takes no share out of them when it sees the share only there.** It would lose the share with its own change, and the person would find it outside the folders they gave. A connection that was given the share itself can do it. Decided by the product manager on 2026-12-14. `delete_folder` refuses the folder around such a share for the same reason.
- **A read-only connection does not get the tool.** A connection that writes can place a share that the person only reads, because nothing in the share changes.

## Consequences

- The connector has fifteen tools. The table of tools in the app's documentation has the new one in every language.
- The rules of a placement stay in `placeShare`, for the site and the connector alike. `moveFolder` in `src/lib/server/notes/workspace.ts` only decides which folders the tool takes.
- `src/lib/server/mcp/move-folder.spec.ts` proves the rules through a connected client.

## Alternatives considered

- **Let such a connection take the share out.** The person would lose nothing, but the connection would lose its access to the share by its own change. Rejected.
- **A tool with a name of its own for shares**, such as `place_shared_folder`. Assistants would have two tools for one idea when [#162](https://github.com/Boathouse-Group/caderno/issues/162) comes. Rejected.
- **The full new path, as `move_note` takes it.** The last segment would be the name of the share, which only its owner changes. Each call with another last segment would be a refusal. Rejected.
