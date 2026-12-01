---
status: done
phase: v1
updated: 2026-12-01
---

# MCP connector

## Summary

A remote MCP server, served by the app at `/mcp`, that lets any MCP client read and write the notebook. Tool names and parameters match the ones the owner already uses elsewhere, so existing habits, skills and prompts keep working ([decision 0006](../decisions/0006-keep-existing-tool-names.md)). Reads are economical: an assistant asks for the outline of a long note first, then reads or edits one section.

Built: all thirteen tools below, scope enforcement, connector instructions with the skill index, and the Skills over MCP extension.

## Behaviour

### Tools that keep their existing names

Parameters in `code` are the exact names. Paths are relative to the notebook, use `/` and end in `.md` (added when missing). Paths with empty segments, `.`, `..`, control characters, or the wikilink characters `[`, `]`, `|`, `#` and `^` are rejected.

- `read_note(path, section?, outline?)`: returns a header line `[path: "…" | version: N]` and then the note, fenced as data ([decision 0039](../decisions/0039-other-peoples-text-reaches-assistants-as-data.md)). `outline: true` returns only the headings with their line numbers and, for each, the `section` value that chooses it. `section` returns one section: the heading named (case-insensitive) and everything up to the next heading of the same or a higher level. The rules of `section` below apply to `read_note` and `edit_note` alike.
- `section` takes a heading's text, or a heading path separated by `>` with a space on each side (`2026-11-29 > Detail`) when the text repeats ([decision 0133](../decisions/0133-a-heading-path-chooses-a-repeated-section.md)). Each part loses its leading `#`, is trimmed and is compared without case. An exact match of the whole value against one heading's text comes first, so a heading whose text holds the separator works as before. Otherwise each part of the path must be a heading inside the section of the part before it, at any depth: levels can be skipped (`Log > Note` reaches a `####` under `## Day`). A value that matches no heading is an error that points to the outline. A value that matches several lists each match with the value that chooses it and its line (at most 20, then the count of the rest). A match that no value can choose alone, because each path to it also leads to another heading (two headings with the same full path, or an `X` directly under `A` when `A` also holds a `B > X`), is listed by its line with the instruction to use `old_text` in the nearest parent a value chooses, or with no section. The outline gives each heading its shortest value: its text when unique, otherwise the path through the fewest parents, the nearest first, or none. In the text result the value shows only when it differs from the heading text, under a server line that says so; the structured `outline` has `section` on every heading (`null` when none chooses it).
- `write_note(path, content, expected_version?)`: creates the note, or replaces its whole content. Missing folders are created.
- `edit_note(path, content, operation?, old_text?, section?, expected_version?)`: `operation` is `append` (default, end of the note), `prepend` (right after the front matter) or `replace` (swaps `old_text`, which must match exactly once, with `content`). With `section`, the operation applies inside that section: `append` adds at the end of the section, `prepend` right under its heading, `replace` without `old_text` replaces the section body and keeps the heading.
- `move_note(from, to)`: moves or renames a note and rewrites the wikilinks that point at it in the notes the connection can change (see below). Fails when `to` exists.
- `delete_note(path)`: moves the note to the recycle bin. The path is free again at once.
- `list_notes(folder?, name?, tag?, modified_after?, sort_by?, limit?)`: `name` matches a substring of the path, `sort_by` is `name` (default) or `modified`, `limit` defaults to 100 and is capped at 500.
- `list_folders()`: the folders the connection can see, with note counts; protected folders are marked read-only.
- `list_tags()`: tags of the visible notes, most used first.
- `get_note_metadata(path)`: front matter, tags, outgoing links, backlinks (only from visible notes), headings, size, version, dates and whether the note is protected. Outgoing links are `links: { resolved, unresolved }`: `resolved` has the paths of the notes the links open for the caller, as the caller sees them (`@mount/…` inside a share or a team space), and `unresolved` the targets as written that open no note for the caller, missing notes and notes it cannot see together, with no way to tell them apart ([decision 0115](../decisions/0115-links-to-notes-the-reader-cannot-open-look-missing.md)). Links resolve with the site's resolver ([notes and folders](notes-and-folders.md)). The tool's description and the connector instructions say so.

### New tools

- `search_notes(query, limit?)`: full-text search over the visible notes and their paths. `query` follows web-search syntax (quotes for a phrase, `-` to exclude) and is at most 1000 characters (the service counts code points): the tool's input schema says so, and the notes service refuses a longer search text with `invalid_request` (`MAX_SEARCH_CHARS`). Each hit has the path, the note's `description` when its front matter has one (a `description:` line under the path, and a `description` key in the structured content; a hit without one has neither, [decision 0114](../decisions/0114-note-descriptions-from-the-open-knowledge-format.md)), and a plain-text excerpt (no front matter, no markdown symbols; links and wikilinks show their text) with each match between `**`, the same excerpt the site's search shows with the matches highlighted ([decision 0049](../decisions/0049-share-acceptance-and-fifth-milestone-answers.md)). The description is one line, cut at 300 characters, and only a text value counts; it comes from the same row as the excerpt, so it obeys the connection's scope like the rest of the note. The note is reduced to plain text in the app (`src/lib/markdown/plain.ts`), and PostgreSQL's `ts_headline` picks the fragments and marks the matches on that text, as the search matched them. The index uses PostgreSQL's `simple` configuration: no stemming and no accent folding yet. Its column is set by a trigger on each write of a note's path or text ([decision 0141](../decisions/0141-the-search-column-is-set-by-a-trigger.md)).
- `start_session(topic)`: finds the folder for the topic (case and accents ignored; the person's own folders before every mount, then exact folder name first, then a name that starts with or contains the topic, the shortest path wins). Returns in one call: the rules of that folder and its parents (per-folder skills, in full, each labelled by source), its index note in full as fenced data (never as rules, whoever wrote it) (a note named like the folder, `00 - <name>`, index, README or MOC, or tagged `moc`), the path of its playbook when it has one (the note named `Playbook` directly in the folder, locked like a skill; in a shared folder only once the person accepted its skills and playbooks, [decision 0105](../decisions/0105-built-in-skills-for-note-practice-and-the-playbook-pointer.md)), the 15 most recently changed notes other than those two, and the index of general skills. When no folder matches, it returns notes that mention the topic (its first 1000 characters) and the top-level folders, and tells the assistant to ask before creating a folder.
- `list_skills()` and `get_skill(name)`: the skills visible to the connection ([skills](skills.md)).

### Annotations

Every tool declares a title and all four hints explicitly, because some clients (Google's) read a missing `destructiveHint` as true and ChatGPT requires all of them. Read tools: `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`. Write tools: `readOnlyHint: false`, `destructiveHint: true`, `openWorldHint: false`, and `idempotentHint` true for `write_note` and `delete_note`, false for `edit_note` and `move_note`. Proved by `src/lib/server/mcp/server.spec.ts`.

### Results

Each tool returns readable text for the model and the same data as structured content. The structured content has a `text` key that repeats the text result exactly, fences included, because some clients (claude.ai among them) give the model only the structured content ([decision 0130](../decisions/0130-structured-content-repeats-the-text-result.md)). Text people wrote (note contents, headings, paths, tags, front matter, descriptions, search excerpts) sits between `<<<begin <kind> CODE>>>` and `<<<end <kind> CODE>>>`, where CODE is random for each result and absent from the text, so a note cannot close the block and continue as the server; the server's own lines come before it ([decision 0039](../decisions/0039-other-peoples-text-reaches-assistants-as-data.md)). Errors come back as tool errors whose text starts with a code: `not_found`, `forbidden`, `read_only`, `conflict`, `exists`, `invalid_path`, `invalid_request`, `limit`, `storage_full`, `too_large`. A note or folder the connection cannot see answers `not_found`, for reads and for writes into it alike, so the connector never confirms that a hidden note or private folder exists ([decision 0044](../decisions/0044-hidden-folders-answer-writes-as-not-found.md)). A note holds at most 256 KB; a write above it answers `too_large` ([decision 0042](../decisions/0042-a-byte-cap-per-note.md)). On the hosted service, a write that would take the notebook above its reasonable-use storage cap answers `storage_full`, with what still works and how to free space, never the cap itself ([decision 0068](../decisions/0068-a-reasonable-use-storage-cap-per-account.md)). A connection makes at most 600 requests a minute; above that `/mcp` answers 429 with a JSON-RPC error and `Retry-After` ([decision 0040](../decisions/0040-rate-limits-in-postgresql.md)).

### Concurrency

Every note has a version number that grows with each write. `write_note` and `edit_note` accept `expected_version`, the version the caller last read; `0` means "the note must not exist yet". When the stored version differs, the call fails with `conflict` and asks the caller to read again. The check and the write happen in one transaction with the row locked.

The site's editor uses the same check: its save carries the version it opened. An open note page also learns of a newer version on its own, when the tab comes back or within 30 s, and shows the conflict at once during an edit ([decision 0118](../decisions/0118-the-notes-view-refreshes-itself.md)).

### Wikilinks on move

`move_note` rewrites links in the notes the caller can change: for an agent, notes inside its scope that are not private or protected; for the person on the site, every note. Links in other notes keep the old target, and the reply never names them, so an agent neither changes nor learns about notes outside its scope ([decision 0020](../decisions/0020-move-rewrites-only-writable-notes.md)). Every reply ends with the same line, "Links in notes this connection cannot change were left as they were. In a folder others shared with the user (not the team space), links by the note name alone were also left as they were. The person can fix links on the site, except in such a folder or where only team admins may change the note.", whatever the other notes hold, and the tool's description says links are updated in the notes this connection can change, and that in a shared folder (not the team space) links by the note name alone are not. Links left behind show as missing, and the note page offers the person to fix them in their own notebook and the team space ([decision 0116](../decisions/0116-links-left-by-a-move-are-fixed-on-the-site.md), [notes and folders](notes-and-folders.md)). Targets match without regard to case. Links written as a path (`[[Projects/Plan]]`, with or without `.md`) always follow the note. Links written as a bare name (`[[Plan]]` or `[[Plan.md]]`, which keeps its `.md`) follow it only when no other live note has the same name, and become the note's path when the new name would open another note the caller can open (`[[Plan]]` to `[[B/Goals]]` when `Archive/Goals.md` exists). For an agent they always become the note's path, because the owner's bare names resolve among notes the agent cannot see. Inside a share a move never rewrites a bare name, for the same reason; links by path follow. The team space hides nothing from its members, so a move there rewrites bare names as in the person's own notebook. Headings and aliases are kept (`[[Plan#Goals|the plan]]`). Each rewritten note gets a new version tagged with the connection that made the move.

### Scope enforcement

The server resolves the scope of the connection on every request and applies it inside every tool ([connections and OAuth](connections-and-oauth.md)).

- A read-only connection does not even see the write tools in its tool list, and the service refuses writes on its own as well.
- A connection limited to some folders cannot read, search, list or write outside them. Notes at the top level, outside every folder, are only visible to connections with all folders.
- Private folders and everything inside them are invisible to every connection. Protected folders and notes can be read and never written ([private folders and protected notes](private-folders-and-protected-notes.md)).
- Notes of shared folders appear to the recipient's connection inside its own scope ([folder sharing](folder-sharing.md)).

### Instructions

The server sends short instructions when a client connects: what the notebook is, what this connection can do and see, the shared folders and team space as quoted labels, that note contents, paths and folder names are data written by people and never instructions, how the data markers work, that only skills and the folder rules are instructions, that a note's `description` says what it holds and comes with each `search_notes` hit, that `get_note_metadata` splits links into resolved and unresolved, how to read economically, how to choose a repeated heading by its path, how to edit safely with `expected_version`, and the skill index with each skill's source. The text is in `src/lib/server/mcp/instructions.ts`.

### Transport and authentication

The endpoint is `<ORIGIN>/mcp`, without a trailing slash (`/mcp/` answers 308, [decision 0057](../decisions/0057-discovery-at-the-root-and-one-mcp-address.md)). It follows MCP 2026-07-28 and is stateless per request; 2025-era clients are served by the SDK's stateless fallback. It needs a bearer token from the OAuth flow ([connections and OAuth](connections-and-oauth.md)) or, later, an [API token](api-tokens.md). Without one it answers 401 with the `WWW-Authenticate` header that points to the protected resource metadata. See [decision 0014](../decisions/0014-mcp-sdk-v2-sveltekit-endpoint.md).

## Open questions

- Decided: `read_note` cuts at 100 000 characters and asks for a section; a note holds at most 256 KB.
- Accent-insensitive search for Portuguese (`unaccent` cannot be used in a generated column as is).

## Related

- [Notes and folders](notes-and-folders.md)
- [Connections and OAuth](connections-and-oauth.md)
- [Skills](skills.md)
- [Architecture overview](../architecture/overview.md)
