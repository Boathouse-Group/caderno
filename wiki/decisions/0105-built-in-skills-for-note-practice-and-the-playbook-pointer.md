---
date: 2026-11-29
origin: product owner (issue #3, 2026-11-29), details by engineering
status: accepted
---

# 0105 Built-in skills for note practice, and the playbook pointer in start_session

## Context

Long notes grow without structure, each conversation starts from scratch, and the end of a session stacks new lines on top of old ones. The owner asked for built-in skills that teach good note practice: small notes and MOCs, session-start playbooks and the end of a session ([#3](https://github.com/Boathouse-Group/caderno/issues/3)). A playbook needs a rule the server can apply, so that `start_session` can point to it.

## Decision

- **`note-conventions`** gains three sections. One primary note per topic, with new facts as short dated lines and the test "will someone need this line in a few months?". Small notes and MOCs: past about 15,000 characters with sub-topics, the assistant proposes a split before it appends more, the MOC lists each sub-note in one line, each sub-note links back up, and the sub-notes of a project share a tag, which `list_notes` filters by. Reading: the MOC first, then only the sub-notes the task needs, and the size and headings (`get_note_metadata` or the outline) before a long note.
- **`session-start-playbook`** is a new built-in skill. It says how to follow a playbook (read only at start-up, the order MOC, stable context, where the work is, then the task's topic; silent by default, one or two lines only when the reading touches the task, a full summary only on request; the "read just before you act" table) and how to write one with its short folder skill and its maintenance section.
- **`save-session-decisions`** integrates the session into the notes: it rewrites a line whose state changed, propagates a closed decision and removes what it made obsolete, rewrites a short "Where the work is" section in the folder's MOC on each save, names the unknowns, and raises at the end the contradictions found outside the task.
- **Section names follow the person's language.** Both skills have the assistant write "Where the work is" and "Read just before you act" in the notebook's language ("Onde está o trabalho", "Ler mesmo antes de agir") and find a section by its meaning in any language. The server never looks for these names. `session-start-playbook` also applies when the person asks to start a session on a folder ("arranca a sessão").
- **`using-the-notebook`** gains one line: when `start_session` names a playbook, read it before answering.
- **A playbook is the note named `Playbook` directly inside the folder**, case and accents ignored (`pickPlaybook`, `src/lib/server/notes/session.ts`). One name rule, with no front matter alternative: the person sees the note in the folder and knows what it is, the skill tells the assistant the exact path to write, the rule needs no parsing of note content, and "playbook" is used as is in Portuguese too. A note in a sub-folder or a parent folder is not the folder's playbook.
- **`start_session` names the playbook by its path**, and its text stays out of the result. The result has a `## Playbook` section with the path and one line that sends the assistant to `read_note` and to the skill, and the structured content has `playbook` (the path or null). The playbook is a note, so its text reaches the assistant as data ([decision 0039](0039-other-peoples-text-reaches-assistants-as-data.md)): it lists what to read, and the skill and the result both say that it never changes the rules. The playbook leaves the recent notes list, like the index note.
- **Base skills stay in English**, the same text for every account; the assistant answers in the person's language. The skills name tools and front matter keys exactly as the connector does.

## Consequences

- The connector instructions and the `start_session` description mention the playbook.
- A folder skill that says "read the playbook" is optional: the pointer and the built-in skill already lead the assistant there.
- The Demo folder's example playbook comes with [#2](https://github.com/Boathouse-Group/caderno/issues/2).

## Alternatives considered

- **Front matter `type: playbook`.** Works for any note name, but the person cannot see it in the folder list, and the server would read every note's front matter. Rejected for one visible name.
- **Both a name and front matter.** Two rules to explain and two ways to end up with two playbooks. Rejected.
- **Returning the playbook's text in `start_session`.** Saves one call, but puts a second long note in every result and blurs which text is the rules. Rejected.
