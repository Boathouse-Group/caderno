---
status: done
phase: v1
updated: 2026-11-29
---

# Skills

## Summary

A skill is a note that tells the assistant how to do a kind of work. Skills are edited in the web app or by the assistant, like any other note. Three delivery layers make sure each client can discover them ([decision 0009](../decisions/0009-skills-as-notes-three-layers.md)).

Progress (2026-11-26): base, user and per-folder skills, the three delivery layers, `start_session` and the skills page on the site are built and proved by `tests/e2e/skills.e2e.ts`. Acceptance of skills in shared folders is built with [folder sharing](folder-sharing.md) (`tests/e2e/sharing.e2e.ts`).

## Behaviour

### What a skill is (decided 2026-11-26, engineering)

- A skill is a markdown note placed directly inside a folder named `Skills`. There is no separate format and no separate editor.
- `Skills/<name>.md` at the top of the notebook is a **user skill**: it applies everywhere.
- `<folder>/Skills/<name>.md` is a **per-folder skill**: the rules of that folder and of its sub-folders.
- Front matter `name` (turned into lowercase with hyphens) and `description` (one sentence on when to use it) follow the Agent Skills format. Without them, the name comes from the file name and the description from the first paragraph.
- **Base skills** ship with the product in `src/lib/server/skills/base/` and are not notes, so they never count toward limits: `using-the-notebook`, `note-conventions`, `save-session-decisions` and `welcome-interview` ([onboarding](onboarding.md)). A user skill with the same name replaces a base skill. Built-in skills for good note practice (small notes, MOCs, session-start playbooks) are tracked in [#3](https://github.com/Boathouse-Group/caderno/issues/3).
- A skill obeys the scope of the connection like any note: a skill in a private folder or outside the connection's folders is not listed.
- **Team skills** live in the `Skills/` folders of a team space (`@<team>/Skills/<name>.md`). They are active for every member without acceptance, and only team admins write them ([teams](teams.md)).

### Delivery layers

1. **Connector instructions.** At every connection the instructions list up to 40 skills (name, source, description) and tell the assistant to call `start_session` when work starts on a topic.
2. **Tools.** `list_skills` lists them; `get_skill(name)` returns one (by name, or by note path when two share a name). `start_session(topic)` returns the rules of the matching folder in full ([MCP connector](mcp-connector.md)).
3. **Skills over MCP.** The official extension (`io.modelcontextprotocol/skills`, SEP-2640, from the MCP SDK v2) serves the same catalogue as `skill://base/<name>/SKILL.md`, `skill://user/<name>/SKILL.md`, `skill://folders/<folder>/<name>/SKILL.md` (own folders), `skill://shared/<folder>/<name>/SKILL.md` (accepted shared folders) and `skill://team/<folder>/<name>/SKILL.md`, with SHA-256 digests the client verifies. Two folders whose names give the same slug get a number, so no two skills share a URI.

### Sources and labels ([decision 0039](../decisions/0039-other-peoples-text-reaches-assistants-as-data.md))

- Every skill carries its source: `built in`, `yours` (the person's own notebook), `folder shared by "<name>"` (accepted by the person) or `team "<name>"`. The instructions, `list_skills`, `get_skill` and `start_session` show the label; names are quoted.
- Skills are the only text presented as instructions. An index note or any other note, in the person's notebook or in a mount, reaches the assistant as fenced data.
- A shared skill is accepted as the exact text the assistant will receive: `/shared` shows the raw `SKILL.md` (front matter and body), not a rendered view that would hide HTML comments, raw HTML or link definitions.

### On the site

`/settings/skills` lists the person's skills, creates a new one (name, when to use it, everywhere or for one folder) as a note from a template and opens it, and shows the built-in skills. Editing a built-in skill, with a personal copy and a way back to the default, is tracked in [#4](https://github.com/Boathouse-Group/caderno/issues/4).

## Open questions

- Whether the instructions should rank skills (e.g. most used first) when there are more than 40.

## Related

- [MCP connector](mcp-connector.md)
- [Folder sharing](folder-sharing.md)
- [Notes and folders](notes-and-folders.md)
