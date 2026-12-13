---
date: 2026-11-30
origin: product owner (issue #56, 2026-11-30), details by engineering
status: accepted
---

# 0124 A built-in skill's copy is written at the first save that changes it

## Context

Built-in skills ship in `src/lib/server/skills/base/` and reach every account. A person can replace one with a copy of their own, a note at `Skills/<name>.md`, and can go back to the default and learn when the default changes ([#4](https://github.com/Boathouse-Group/caderno/issues/4)).

[Decision 0106](0106-a-built-in-skill-edited-as-the-persons-own-copy.md) had "Edit" write that copy before it opened the note. Opening a built-in skill to read it, with no change, made a copy: from then on it replaced the built-in skill for every connection, counted toward the note limit and the storage cap, and no longer got updates of the shipped file ([#56](https://github.com/Boathouse-Group/caderno/issues/56)). This decision supersedes 0106 and states the whole rule set, so it is the only page to read.

## Decision

- **The default stays in one place**, the shipped file. A person's edit never changes it.
- **Where the person finds them.** The built-in skills are listed in the Skills folder of the notes tree ([decision 0125](0125-skills-as-a-folder-in-the-notes-tree.md)), one entry per name: the person's copy when it exists, the built-in skill otherwise. A built-in skill opens read only at `/skills/<name>`, with "Edit"; with a copy, that page shows "Open your copy" and the default text. The old addresses redirect: `/settings/skills` to the Skills folder, `/settings/skills/<name>` to `/skills/<name>/edit`.
- **"Edit" writes nothing.** It is a link to `/skills/<name>/edit`, which shows the shipped text, with the `default-version` line the copy will carry, in the note editor, with Save and Cancel. Cancel and leaving the page write nothing, and Cancel goes back to `/skills/<name>`. A person who already has a copy is sent to it.
- **The copy is written at the first save whose text differs from the shipped file** (`sameAsDefault`, `src/lib/server/skills/skills.ts`). A save with no change writes nothing and goes back to `/skills/<name>`. Once written, the copy opens as a note.
- **What counts as no change.** Without its `default-version` line, the text is the current shipped file, or the shipped file of the version that line names. Line endings and trailing whitespace (at the end of a line or of the text) do not count, by the owner's choice (2026-11-30). Any other difference does, front matter included. Shipped files before this decision are known by a hash of their text per version (`EARLIER_DEFAULTS`), so the repository keeps no old copies of them; a shipped file changed after it needs no entry, because copies are no longer made without a change.
- **The copy is the shipped file as it is, with one front matter line added**: `default-version: "<hash>"`, the first 12 hex characters of the SHA-256 of the shipped file (`baseCopyContent`, `src/lib/server/skills/skills.ts`).
- **The copy replaces the built-in skill everywhere.** A general skill of the person's (`Skills/`) with a built-in skill's name replaces it in `listSkills`, so the connector instructions, `list_skills`, `get_skill`, `start_session` and the Skills over MCP catalogue all carry one skill under that name. The rule holds for a note written by hand too. Folder skills, shared ones and team skills never replace a built-in skill.
- **The label says so**: `yours, replaces the built-in one; Skills/<name>.md` ([decision 0039](0039-other-peoples-text-reaches-assistants-as-data.md)).
- **The copy is a normal note.** It has versions, and it obeys the connection's scope and private folders (a connection that cannot see `Skills/` gets the built-in text).
- **The copy counts toward the limits like any note**, by the owner's choice (2026-11-29). The built-in skills themselves never count, because they are not notes. The copy counts toward the plan's note limit, and its bytes count toward the reasonable-use storage cap of [decision 0068](0068-a-reasonable-use-storage-cap-per-account.md), which already counts every note an account owns, skills included. Writing the copy is a new note under 0068's rules, so at the cap or at the note limit the save is refused with the usual message, the person's text stays in the editor and the built-in text keeps working.
- **Back to the default** is on the copy's note page, with "Your copy" and "Read the default" (a link to `/skills/<name>`). It deletes the copy into the recycle bin, after a confirmation, so it can be restored like any note, and opens `/skills/<name>`. The built-in skill is served again at once. The copy keeps counting toward the cap until it is deleted for good, as 0068 says for every note.
- **A newer default.** When the copy's `default-version` differs from the hash of the shipped file, the copy's note page says that a newer default exists, and "Read the default" opens it to compare. Nothing merges. A copy without the line (written by hand, or the line removed) shows no notice. An unquoted all-digit value, which YAML reads as a number, still counts.
- **Copies made by the old "Edit" are cleaned up once.** At start-up, `returnUnchangedCopiesOnce` (`src/lib/server/skills/copies.ts`, called from the `init` hook after the migrations) looks at every live note at `Skills/<built-in name>.md` with a `default-version` line, in accounts that are not a team's. A copy with no change goes to the recycle bin, as "Back to the default" does, and the built-in skill is served again; a copy with any other change stays as it is. A note without the `default-version` line is never touched, even when its text is the shipped one. The delete checks the version it read (`deleteNote` accepts an `expectedVersion`, checked like a write's), so a copy changed meanwhile stays. Each copy sent to the bin is logged at info level with its owner's id and its path, never its text. The delete goes through the person's own scope, so the copy's history shows the person as the one who deleted it. A row of kind `skill_copies_returned` in `operation_run` records the run, and a start that finds it does nothing. A run that left a copy for later, because its note was busy or the account of its owner is suspended, leaves no row, so the next start runs it again. The task is idempotent, so two instances that start together at most both run it.

## Consequences

- Every change to a shipped skill file, its description included, shows the notice to people with a copy of it.
- An account that edits all built-in skills holds five more notes.
- The assistant can change a copy like any skill note, within its scope.
- A person who opened a built-in skill only to read it gets the built-in skill back after the upgrade, with the copy in the recycle bin, where it can be restored like any deleted note.

## Alternatives considered

- **Copies that never count toward the note limit**, through the template flag or a path rule. The template flag also hides a note from the milestones and the lifecycle emails, and a path rule would repeat in every count. Rejected for a cost of at most five notes.
- **Storing the copied version in a table.** Survives the person removing the front matter line, but adds a migration and a second place to keep in step with the note. Rejected.
- **Comparing with the copy's first version.** Needs no front matter, but a copy written by hand would always show a newer default. Rejected.
- **Merging a newer default into the copy.** The person's text and the default can disagree in any line. Rejected: the person compares and decides.
- **Opening a draft on the note page** (`/notes/Skills/<name>.md` for a note that does not exist). Reuses the page, but its toolbar, the note check and the version line all assume a note; every one would need a draft case. Rejected for a small page of its own.
- **A SQL migration for the cleanup.** SQL cannot compare the text as `sameAsDefault` does, and moving a note to the recycle bin records a version through the notes service. Rejected.
- **Running the cleanup at every start.** Costs a scan of the copies at every start and would bin a copy a person writes later with the shipped text on purpose. Rejected for a run recorded once.
- **Keeping the old shipped files in the repository.** Lets the comparison read them, but keeps text nobody ships. Rejected for one hash per version.

## Related

- [Decision 0125: skills as a folder in the notes tree](0125-skills-as-a-folder-in-the-notes-tree.md)
- [Skills](../features/skills.md)
