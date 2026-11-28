---
status: done
phase: v1
updated: 2026-11-27
---

# Export and import

## Summary

A person can take their notes out and bring notes in without leaving markdown. Export keeps working even when an account has reached its limits.

Built 2026-11-26 (`src/lib/server/notes/transfer.ts`, `/settings/data`, `/export/notebook.zip`, `/export/note/<path>`), proved by `tests/e2e/data.e2e.ts` and `src/lib/server/notes/transfer.spec.ts`. Site search (`/search`, magnifier in the header) was built in the same change; it uses the same index as `search_notes` and covers shared folders the person accepted. Its excerpts are plain text with the matches highlighted, as described for `search_notes` in the [MCP connector](mcp-connector.md).

## Behaviour

### Export

- **Full export**: a zip file with all live notes of the person as markdown files, in their folder structure, inside one folder named `notebook-<date>`. The recycle bin and folders shared by others are not included (they belong to their owner). The button posts a form: `/export/notebook.zip` answers only a POST from the site, never a link or an image elsewhere, and at most 10 exports an hour per person ([decision 0045](../decisions/0045-exports-are-form-posts.md)). The team space and its audit log export the same way.
- **Single note**: the markdown of one note ("Download" on the note page).
- **PDF**: "Print" on the note page; the header, the notes list and the buttons are hidden in print.

### Import

- A zip of markdown files, in their folder structure, becomes notes and folders. One folder wrapping everything (as exports and most zip tools make) is dropped.
- Existing notes are kept by default; with "Replace notes that already exist" they get the imported text as a new version.
- Other files (images, `.obsidian/`, `__MACOSX/`, names a note cannot have) are left out and listed after the import.
- Limits against zip bombs: 50 MB unpacked in total and 5000 files; above them the import stops before writing anything. The page states the smaller of 50 MB and the server's request limit (`BODY_SIZE_LIMIT`, `52M` in every deployment, [decision 0048](../decisions/0048-self-hosted-port-and-body-size.md)).
- A note above the note cap (256 KB, [decision 0042](../decisions/0042-a-byte-cap-per-note.md)) is left out and named after the import; the rest is imported.
- At most 10 imports an hour per person ([decision 0040](../decisions/0040-rate-limits-in-postgresql.md)).

### Limits and states

- Export is always available. A read-only account (for example when a team trial has ended without payment, see [plans and limits](plans-and-limits.md)) can still export everything.
- Import creates notes, so it follows the note limit of the hosted service, and its reasonable-use storage cap: the import stops at the first file that does not fit, keeps what it imported and says so ([decision 0068](../decisions/0068-a-reasonable-use-storage-cap-per-account.md)).
- Private folders and protected notes are included in the exports of their owner.
- Favourites are not exported, and an import creates none ([decision 0064](../decisions/0064-favourites-per-person-follow-the-note.md)).

## Open questions

- How import handles name collisions and front matter that is not valid YAML.
- Whether the export includes version history or only the current text.
- Whether images referenced by markdown are left as plain links, given that the app hosts no images ([decision 0005](../decisions/0005-no-attachments-text-visuals.md)).

## Related

- [Notes and folders](notes-and-folders.md)
- [Versions and activity](versions-and-activity.md)
- [Plans and limits](plans-and-limits.md)
- [Self-hosting](self-hosting.md)
