---
status: done
phase: v1
updated: 2026-12-13
---

# Skills

## Summary

A skill is a note that tells the assistant how to do a kind of work. Skills are edited in the web app or by the assistant, like any other note. Three delivery layers make sure each client can discover them ([decision 0009](../decisions/0009-skills-as-notes-three-layers.md)).

Progress (2026-11-26): base, user and per-folder skills, the three delivery layers, `start_session` and the skills on the site (since 2026-11-30 a folder of the notes tree, [decision 0125](../decisions/0125-skills-as-a-folder-in-the-notes-tree.md)) are built and proved by `tests/e2e/skills.e2e.ts`. Acceptance of skills in shared folders is built with [folder sharing](folder-sharing.md) (`tests/e2e/sharing.e2e.ts`).

## Behaviour

### What a skill is (decided 2026-11-26, engineering)

- A skill is a markdown note placed directly inside a folder named `Skills`. There is no separate format and no separate editor.
- `Skills/<name>.md` at the top of the notebook is a **user skill**: it applies everywhere.
- `<folder>/Skills/<name>.md` is a **per-folder skill**: the rules of that folder and of its sub-folders.
- Front matter `name` (turned into lowercase with hyphens) and `description` (one sentence on when to use it) follow the Agent Skills format. Without them, the name comes from the file name and the description from the first paragraph.
- **Base skills** ship with the product in `src/lib/server/skills/base/` and are not notes, so they never count toward limits: `using-the-notebook`, `note-conventions`, `save-session-decisions`, `session-start-playbook` and `welcome-interview` ([onboarding](onboarding.md)). They are in English, the same text for every account. A user skill with the same name replaces a base skill: the assistant gets only the person's one, labelled `yours, replaces the built-in one` ([decision 0124](../decisions/0124-a-built-in-skill-copy-is-written-at-the-first-save-that-changes-it.md)).

### Good note practice ([decision 0105](../decisions/0105-built-in-skills-for-note-practice-and-the-playbook-pointer.md))

- `note-conventions`: one primary note per topic with short dated lines; past about 15,000 characters with sub-topics, propose a split into a MOC and sub-notes that link back up and share a tag; above 64 KB, where the connector's answers and the site's editor say the size, the split is overdue ([decision 0161](../decisions/0161-a-notice-when-a-note-passes-64-kb.md)); read the MOC first and check a long note's size and headings before reading it. Every note gets a `description` in its front matter (one sentence in the person's language, under 160 characters, added when a note without one is edited and kept right in the same edit), the MOC lists each note with its link and description, and reading starts by picking notes by their description in `search_notes` results or the MOC ([decision 0114](../decisions/0114-note-descriptions-from-the-open-knowledge-format.md)).
- `session-start-playbook`: how to follow and write a folder's playbook. Start-up is read only and silent by default; the assistant speaks first in one or two lines only when the reading touches the task, and gives a full summary only on request.
- `save-session-decisions`: rewrite a line whose state changed, propagate closed decisions, rewrite the MOC's "Where the work is" section on each save, name the unknowns, raise the contradictions found outside the task.
- Both skills have the assistant write section names in the person's language ("Onde está o trabalho", "Ler mesmo antes de agir") and find a section by its meaning in any language. `session-start-playbook` also applies when the person asks to start a session on a folder.
- `using-the-notebook`, `note-conventions` and `save-session-decisions` say that a repeated heading is chosen by its path as `section` (`2026-11-29 > Details`), and `using-the-notebook` that the outline gives the value for each heading ([decision 0133](../decisions/0133-a-heading-path-chooses-a-repeated-section.md)).
- `note-conventions` has a Formatting section: the syntax the reader shows (links to headings and blocks, embeds, callouts, highlights, footnotes, math, Mermaid, task marks, comments, the HTML allowlist), when to use each, and what it does not show (images and files, search and Bases blocks). `using-the-notebook` points to it ([decision 0131](../decisions/0131-obsidian-syntax-in-the-reader.md)).
- **A playbook** is the note named `Playbook` directly inside a folder, case and accents ignored, and never a note directly inside a `Skills` folder (a skill named `playbook.md` is a skill, as acceptance already treats it). Of several twins of the name in one folder (`Playbook.md` and `playbook.md`), the first by path is the one named, in every session. `start_session` names it by path in a `## Playbook` section and sends the assistant to `read_note` and to `session-start-playbook`; its text is data and never changes the rules. **A playbook is locked and accepted like a skill** ([decision 0105](../decisions/0105-built-in-skills-for-note-practice-and-the-playbook-pointer.md)): any note whose name folds to `Playbook` (`playbook.md` too) has the write lock of the notes in `Skills/`, so in a shared folder only the owner, and in a team space only admins, create, change, rename, move or delete it, or move a note into or out of that name, with the skills' refusal for everyone else. The person's own connections write it as they write the person's skills (not read-only ones, not when it is protected). `start_session` names it with no check of who wrote it: always in the person's own notebook and in a team space, in a shared folder only while the recipient's acceptance of that folder's skills and playbooks holds. Every new account's Demo folder holds an example, `Demo/Playbook.md` with its folder skill `Demo/Skills/playbook.md`, and two notes that explain the built-in skills and how skills work ([onboarding](onboarding.md), [decision 0107](../decisions/0107-a-demo-folder-for-every-new-account.md)).
- A skill obeys the scope of the connection like any note: a skill in a private folder or outside the connection's folders is not listed.
- **Team skills** live in the `Skills/` folders of a team space (`@<team>/Skills/<name>.md`). They are active for every member without acceptance, and only team admins write them ([teams](teams.md)). The team space's playbooks follow the same rule.

### Delivery layers

1. **Connector instructions.** At every connection the instructions list up to 40 skills (name, source, description) and tell the assistant to call `start_session` when work starts on a topic.
2. **Tools.** `list_skills` lists them; `get_skill(name)` returns one (by name, or by note path when two share a name). `start_session(topic)` returns the rules of the matching folder in full and names its playbook ([MCP connector](mcp-connector.md)).
3. **Skills over MCP.** The official extension (`io.modelcontextprotocol/skills`, SEP-2640, from the MCP SDK v2) serves the same catalogue as `skill://base/<name>/SKILL.md`, `skill://user/<name>/SKILL.md`, `skill://folders/<folder>/<name>/SKILL.md` (own folders), `skill://shared/<folder>/<name>/SKILL.md` (accepted shared folders) and `skill://team/<folder>/<name>/SKILL.md`, with SHA-256 digests the client verifies. Two folders whose names give the same slug get a number, so no two skills share a URI.
   - The extension accepts a description of 1 to 1,024 characters. A longer one is cut to 1,023 characters and an ellipsis, in the extension only: the instructions, `list_skills` and the site keep the full text.
   - A name cut at 64 characters can end with a hyphen, which the extension refuses. The extension gets that name without the hyphen, in the address and in the front matter. When another skill of the same folder then has the same name, one of the two gets a number in its address.
   - A skill that the extension still cannot serve is left out of it, and the others are served. An example is a skill with no description and no paragraph to take one from. Its address answers as one where no skill is, for `skills/get` and `resources/read`. The server logs one warning for the request, with the number of skills left out and, for the first five, the note's id and the lengths of the name and the description. It has no text of the note. The tools still give the skill.

### Sources and labels ([decision 0039](../decisions/0039-other-peoples-text-reaches-assistants-as-data.md))

- Every skill carries its source: `built in`, `yours` (the person's own notebook; `yours, replaces the built-in one` for a copy of a built-in skill), `folder shared by "<name>"` (accepted by the person) or `team "<name>"`. The instructions, `list_skills`, `get_skill` and `start_session` show the label; names are quoted.
- Skills are the only text presented as instructions. An index note or any other note, in the person's notebook or in a mount, reaches the assistant as fenced data.
- A shared skill is accepted as its whole text: `/shared` shows the raw `SKILL.md` (front matter and body), not a rendered view that would hide HTML comments, raw HTML or link definitions. The assistant receives that text, except that the Skills over MCP extension can cut the end of a description over 1,024 characters and a hyphen at the end of a name. A shared folder's playbooks are accepted with its skills, each shown as the note's own text, and their path and text are part of the fingerprint.

### On the site

Skills live in the notes tree; the settings have no skills tab ([decision 0125](../decisions/0125-skills-as-a-folder-in-the-notes-tree.md)). `/settings/skills` answers 308 to `/folder/Skills`, and `/settings/skills/<name>` to `/skills/<name>/edit`.

- **The root Skills folder** is always at the top level of the tree, for every account, also before the person has a skill: `/folder/Skills` answers without a folder row, with no rename, move, delete, share or marks until the person writes a skill there. It shows the built-in skills and the person's own skills (`Skills/`), one entry per name: the copy when it exists, the built-in skill otherwise. A built-in skill has "Built in" for screen readers in the tree, and the "Built in" badge with its description on the folder page; a copy has the "Your copy" badge.
- **The skill icon** ([#107](https://github.com/Boathouse-Group/caderno/issues/107), [decision 0160](../decisions/0160-every-skill-has-the-puzzle-piece-icon.md)): every skill, built in or written by a person, in any `Skills` folder, has the puzzle piece in place of the note icon, in the tree, on the folder page, on Home, in the settings' list of protected notes and in the list of notes of a template's public page. Its name for screen readers is "Skill". A note in a subfolder of a `Skills` folder is not a skill and keeps the note icon. The rule is `skillFolderOf` (`src/lib/notes/skills.ts`), the one that decides what an assistant gets as a skill.
- **The skills folder icon** ([#58](https://github.com/Boathouse-Group/caderno/issues/58)): in the tree, every folder that holds skills (the root Skills folder, a `<folder>/Skills` and the team space's `@<team>/Skills`, by the rule of `isSkillsFolder`) has a folder icon with a puzzle piece inside ([design system](design-system.md)). Other folders keep the plain one.
- **The built-in skills are not notes there either**: no note is written for them, they never count toward the note limit or the storage cap, they are never exported, and private folders do not affect them.
- **A new skill** is created from the "New skill" form (name, and when the assistant should use it) on the folder page of `Skills` and of every `<folder>/Skills` of the person's own notebook, as a note from a template in that folder, and then opens. The name is the note's file name, so a name with "/" or "\" is refused with the form's invalid-name message, in this form and in the Team tab's. Shares and team spaces have no form; team skills keep the Team tab's form ([teams](teams.md)).
- **Not in the root folder:** per-folder skills (they stay in their own `Skills` folder), team skills (`@<team>/Skills/`) and the skills of shared folders, whose acceptance stays on `/shared` ([folder sharing](folder-sharing.md)).

### Editing a built-in skill ([decision 0124](../decisions/0124-a-built-in-skill-copy-is-written-at-the-first-save-that-changes-it.md), [decision 0125](../decisions/0125-skills-as-a-folder-in-the-notes-tree.md))

- A built-in skill opens read only at `/skills/<name>`, in the notebook view: name, description, rendered text (rendered in the reader's browser, as a note, [decision 0151](../decisions/0151-history-and-skill-pages-render-in-the-browser.md)), the "Built in" badge and "Edit". With a copy it shows "Open your copy" and the default text under "The default text". Its text reads like a note's, at the size the person chose, with the same text size buttons after "Edit" ([decision 0126](../decisions/0126-the-reader-chooses-the-size-of-a-notes-text.md)).
- "Edit" opens `/skills/<name>/edit`: the shipped file, with `default-version: "<hash>"` added to its front matter, in the note editor, with Save and Cancel. It writes nothing. A person who has a copy is sent to it. The shipped file never changes.
- The person's copy, `Skills/<name>.md`, is written at the first save whose text differs from the shipped file, and then opens as a note. A save with no change writes nothing and goes back to `/skills/<name>`, as Cancel does. Line endings and trailing whitespace are no change; any other difference is. At the note limit or the storage cap the save is refused and the text stays in the editor.
- Copies the old "Edit" made with no change are sent to the recycle bin once, at the first start of a version with this rule, on the hosted service and on every self-hosted install: a copy with a `default-version` line whose text is the current shipped file, or the shipped file of that version, apart from line endings and trailing whitespace. A copy with any other change stays. The server log names each copy it sent to the bin (the owner's id and the path, no text), and the copy's history shows the person as the one who deleted it ([decision 0124](../decisions/0124-a-built-in-skill-copy-is-written-at-the-first-save-that-changes-it.md)).
- The copy is a normal note: versions, scope and private folders apply, and it counts toward the note limit and the storage cap. A connection that cannot see `Skills/` gets the built-in text.
- The copy's note page shows "Your copy", "Read the default" (a link to `/skills/<name>`) and, where the person may change the note, "Back to the default". "Back to the default" asks first, then moves the copy to the recycle bin, where it can be restored, and opens `/skills/<name>` with "<name> is back to the default. Your copy is in the recycle bin."; the built-in skill is served again at once.
- When the shipped file changed after the copy was made, the copy's note page says that a newer default exists. Nothing merges. The version is a hash of the shipped file computed at build time, so any edit of a file in `base/` (as the `description` lines of [decision 0114](../decisions/0114-note-descriptions-from-the-open-knowledge-format.md)) reaches every account without a copy at once, and shows the notice to every account with one.

Tests: `src/lib/server/skills/skills.spec.ts`, `src/lib/server/skills/copies.spec.ts`, `src/lib/notes/tree.spec.ts`, `src/lib/notes/skills.spec.ts`, `src/routes/(notebook)/skills-folder.spec.ts`, the skill icon in the stories of `NoteTree` and `NoteIcon`, `folder-page.svelte.spec.ts`, `notes-page.svelte.spec.ts` and `folders-page.svelte.spec.ts`, `src/routes/(notebook)/skills/[name]/edit/edit-built-in.spec.ts`, `tests/e2e/skills.e2e.ts`; the playbook's lock and acceptance in `src/lib/server/sharing/sharing.spec.ts`, `src/lib/server/notes/site-changes.spec.ts`, `src/lib/server/teams/teams.spec.ts`, `tests/e2e/sharing.e2e.ts` and `tests/e2e/teams.e2e.ts`.

## Open questions

- Whether the instructions should rank skills (e.g. most used first) when there are more than 40.

## Related

- [MCP connector](mcp-connector.md)
- [Folder sharing](folder-sharing.md)
- [Notes and folders](notes-and-folders.md)
