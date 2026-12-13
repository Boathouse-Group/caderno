---
date: 2026-11-30
origin: product owner (issue #57, 2026-11-30), details by engineering
status: accepted
---

# 0125 Skills are a folder in the notes tree, with the built-in skills

Partly superseded on 2026-12-13 by [decision 0160](0160-every-skill-has-the-puzzle-piece-icon.md): a built-in skill no longer has a sparkle icon, every skill has the puzzle piece. Everything else stands.

## Context

Skills lived in a settings tab, `/settings/skills`: the person's skills, a form for a new one and the built-in skills with "Edit" and "Back to the default" ([decision 0124](0124-a-built-in-skill-copy-is-written-at-the-first-save-that-changes-it.md)). The person's own skills are notes in `Skills/` ([decision 0009](0009-skills-as-notes-three-layers.md)), so they also showed in the notes tree, but the built-in skills did not, and a new account had no Skills folder at all. The owner asked for skills to live where the person already works with notes, with no skills section in the settings ([#57](https://github.com/Boathouse-Group/caderno/issues/57)), and answered the issue's open questions.

## Decision

- **The settings have no skills tab.** `/settings/skills` answers 308 to `/folder/Skills`, and `/settings/skills/<name>` answers 308 to `/skills/<name>/edit`, so old links, bookmarks and the A7 email (which now links to `/folder/Skills` itself) keep working.
- **A root "Skills" folder is always in the notes tree**, for every account, also before the person has a skill of their own. `buildTree` adds it, and the folder page `/folder/Skills` answers when no folder row exists yet; such a folder has no rename, move, delete, share or private and protected marks, since there is nothing to change. Once the person writes a skill there, it is an ordinary folder with all of them.
- **It shows the built-in skills and the person's own skills (`Skills/`), one entry per name**: the person's copy when it exists, the built-in skill otherwise (`skillsFolder`, `src/lib/server/skills/skills.ts`, with the same rule as `listSkills`: a general skill whose name is a built-in skill's replaces it). In the tree a built-in skill has a sparkle icon and "Built in" for screen readers; on the folder page it has the "Built in" badge and its description, and a copy has the "Your copy" badge.
- **The built-in skills are not notes.** They are served from the shipped files as before: no note is written for them, no account holds a copy it did not save, an update of a shipped file reaches every account at once, and they never count toward the note limit or the storage cap. They are never exported, and private folders do not affect them: a private `Skills` folder hides the person's own skills from assistants, and the built-in ones are listed as before.
- **A built-in skill opens read only** at `/skills/<name>`, a page of the notebook view ([decision 0063](0063-the-notebook-view-and-its-sidebar.md)): its name, description and rendered text, the "Built in" badge and "Edit". "Edit" opens `/skills/<name>/edit`, the editor of decision 0124: nothing is written until a save changes the text, a save with no change and Cancel go back to `/skills/<name>`. A person with a copy sees "Open your copy" and the default text under "The default text", to compare.
- **The copy opens as a note**, `Skills/<name>.md`, and its note page carries "Your copy", "Read the default" (a link to `/skills/<name>`), "Back to the default" when the person may change the note, and the "newer default" notice when the shipped file changed since the copy was made. "Back to the default" asks first, moves the copy to the recycle bin (the note page's `resetDefault` action, refused for any note that is not a copy) and opens `/skills/<name>` with the success line.
- **A new skill is created from the folder.** The folder page of `Skills` and of every `<folder>/Skills` of the person's own notebook has the "New skill" form, with the name and the "when to use it" line of the old form; the skill goes into that folder (`createSkill`). The old "Everywhere, or only inside one folder" choice is now the folder the form is on. Folders in a share or a team space have no form.
- **What stays where it was.** Accepting the skills and playbooks of a shared folder stays on "Shared with me" (`/shared`). Team skills stay in `@<team>/Skills/`, with their form on the Team tab ([decision 0026](0026-team-space-and-administration.md)). Per-folder skills stay in their own folder. None of them appear in the root Skills folder.
- **The assistant side does not change.** The connector instructions, `list_skills`, `get_skill`, `start_session` and Skills over MCP read `listSkills` as before, with the same labels ([decision 0039](0039-other-peoples-text-reaches-assistants-as-data.md)).

## Consequences

- The rules of a built-in skill's copy are those of [decision 0124](0124-a-built-in-skill-copy-is-written-at-the-first-save-that-changes-it.md), which names these pages. A form posted from a `/settings/skills` page loaded before this change gets no answer from the old actions, which are gone; the person reloads and lands in the folder.
- The view's layout reads the notes of `Skills/` with their text on every load, to tell a copy from another skill. It is one query, limited to that folder.
- The sidebar always has a tree, so "No notes yet" shows above it with the Skills folder below.
- Routes `/skills/[name]` and `/skills/[name]/edit` join the route list of the error reports (`ROUTE_IDS`); a built-in skill's name is product text, never the person's.

## Alternatives considered

- **Opening a built-in skill at `/notes/Skills/<name>.md` when no copy exists.** One address per name, but the note page, its toolbar, its history and its refresh all assume a note; every one would need a case for a text that is not one. Rejected for a small page of its own.
- **A `/skills` page apart from the folder page.** The tree's folder link and every note's breadcrumb already lead to `/folder/Skills`; a second page for the same folder would split it. Rejected.
- **Writing the built-in skills as notes in each account.** Shows them in the tree for free, but they would count toward the limits, go into exports and stop getting updates of the shipped files. Rejected, as in [decision 0009](0009-skills-as-notes-three-layers.md).
- **Listing accepted shared skills and team skills in the root folder.** The owner kept them in their own folders and acceptance on `/shared`.

## Related

- [Decision 0124: a built-in skill's copy is written at the first save that changes it](0124-a-built-in-skill-copy-is-written-at-the-first-save-that-changes-it.md)
- [Decision 0063: the notebook view and its sidebar](0063-the-notebook-view-and-its-sidebar.md)
- [Skills](../features/skills.md)
- [Notes and folders](../features/notes-and-folders.md)
