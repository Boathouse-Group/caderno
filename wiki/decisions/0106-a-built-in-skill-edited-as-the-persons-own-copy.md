---
date: 2026-11-29
origin: product owner (issue #4, 2026-11-29), details by engineering
status: superseded
---

# 0106 A built-in skill is edited as the person's own copy

Superseded on 2026-11-30 by [decision 0124](0124-a-built-in-skill-copy-is-written-at-the-first-save-that-changes-it.md): "Edit" opens the shipped text in an editor and writes nothing, the copy is written at the first save whose text differs from the shipped file, and 0124 states the whole rule set.

## Context

Built-in skills ship in `src/lib/server/skills/base/` and reach every account. A person could already replace one by writing a note with the same name in `Skills/`, but only by hand, and the assistant then received both the built-in skill and the person's note under one name. The owner asked for an "Edit" action, a way back to the default, and a notice when the default changes after a person copied it ([#4](https://github.com/Boathouse-Group/caderno/issues/4)).

## Decision

- **The default stays in one place**, the shipped file. A person's edit never changes it.
- **"Edit" makes a copy as a note**, `Skills/<name>.md`, from the shipped file as it is, with one front matter line added: `default-version: "<hash>"`, the first 12 hex characters of the SHA-256 of the shipped file (`baseCopyContent`, `src/lib/server/skills/skills.ts`). The settings page then opens the note. When the person already has a copy, "Edit" opens it.
- **The copy replaces the built-in skill everywhere.** A general skill of the person's (`Skills/`) with a built-in skill's name replaces it in `listSkills`, so the connector instructions, `list_skills`, `get_skill`, `start_session` and the Skills over MCP catalogue all carry one skill under that name. The rule holds for a note written by hand too. Folder skills, shared ones and team skills never replace a built-in skill.
- **The label says so**: `yours, replaces the built-in one; Skills/<name>.md` ([decision 0039](0039-other-peoples-text-reaches-assistants-as-data.md)).
- **The copy is a normal note.** It has versions, and it obeys the connection's scope and private folders (a connection that cannot see `Skills/` gets the built-in text).
- **The copy counts toward the limits like any note**, by the owner's choice (2026-11-29). The built-in skills themselves never count, because they are not notes. The copy counts toward the plan's note limit, and its bytes count toward the reasonable-use storage cap of [decision 0068](0068-a-reasonable-use-storage-cap-per-account.md), which already counts every note an account owns, skills included. Creating the copy is a new note under 0068's rules, so at the cap or at the note limit "Edit" is refused with the usual message, and the built-in text keeps working. Back to the default moves the copy to the recycle bin, where it still counts toward the cap until it is deleted for good, as 0068 says for every note. An exemption would need a path rule in every count of notes (the plan, the lifecycle emails, the milestones) for at most one note per built-in skill.
- **Back to the default** deletes the copy into the recycle bin, after a confirmation, so it can be restored like any note. The built-in skill is served again at once.
- **A newer default.** When the copy's `default-version` differs from the hash of the shipped file, the page says that a newer default exists and lets the person read it next to their copy. Nothing merges. A copy without the line (written by hand, or the line removed) shows no notice. An unquoted all-digit value, which YAML reads as a number, still counts.
- **The settings page** lists each built-in skill with "Default" or "Your copy", the default text behind its name, "Edit" for a default, "Open your copy" and "Back to the default" for a copy. A copy is listed only there, so "Your skills" shows the person's other skills.

## Consequences

- Every change to a shipped skill file, its description included, shows the notice to people with a copy of it.
- An account that edits all built-in skills holds five more notes.
- The assistant can change a copy like any skill note, within its scope.

## Alternatives considered

- **Copies that never count toward the note limit**, through the template flag or a path rule. The template flag also hides a note from the milestones and the lifecycle emails, and a path rule would repeat in every count. Rejected for a cost of at most five notes.
- **Storing the copied version in a table.** Survives the person removing the front matter line, but adds a migration and a second place to keep in step with the note. Rejected.
- **Comparing with the copy's first version.** Needs no front matter, but a copy written by hand would always show a newer default. Rejected.
- **Merging a newer default into the copy.** The person's text and the default can disagree in any line. Rejected: the person compares and decides.
