---
date: 2026-12-13
origin: product owner (issue #107), details by engineering
status: accepted
---

# 0160 Every skill has the puzzle-piece icon in the lists of notes

## Context

In the notes tree and on the folder page a built-in skill had a sparkle icon ([decision 0125](0125-skills-as-a-folder-in-the-notes-tree.md)), and a person's own skill had the icon of any note. The two kinds of skill looked different from each other, and a person's own skill looked like a note that steers nothing. The folder that holds them already had a puzzle piece in its icon ([#58](https://github.com/Boathouse-Group/caderno/issues/58)). The owner asked for one icon for every skill ([#107](https://github.com/Boathouse-Group/caderno/issues/107)).

## Decision

- **Every skill shows the puzzle piece in place of the note icon**, built in or not, in every list that shows a note icon: the notes tree, the folder page, Favourites and Recent on Home, the protected notes of the settings and the list of notes of a template's public page (`/modelos/<name>`). The sparkle icon of the built-in skills is gone. The search results show no icon, as before.
- **A note is a skill by the rule the server uses**: its direct parent folder is named `Skills`. `skillFolderOf` moved to `src/lib/notes/skills.ts`, and the server and the browser use that one function. A note in a subfolder of a `Skills` folder keeps the note icon. The one exception is a folder named `Skills` that is shared by itself: it mounts as `@Skills`, so the path of its notes (`@Skills/x.md`) has no parent named `Skills` and they keep the note icon, like the folder's own mark, although the assistant gets them as skills once they are accepted (`sharedSkills` reads them inside the mount, where the folder is the root `Skills`). The wider checks that lock notes (`isInSkillsFolder`, `isLockedPath`) are for authorization and never choose an icon.
- **The shape is the one of the skills folder's mark**, one constant in `SkillIcon.svelte`, drawn as an outline in its own 24 × 24 view box with the Lucide stroke. It takes the size, the colour and the breakpoints of the note icon of each list.
- **The icon has a name, "Skill"**, since it says something the row's text does not. The note icon stays hidden from screen readers. A row reads "Skill playbook", and a built-in one still ends with "Built in".

## Consequences

- The rest of [decision 0125](0125-skills-as-a-folder-in-the-notes-tree.md) stands: the "Built in" and "Your copy" badges still tell the two kinds apart on the folder page, and the hidden "Built in" text does in the tree.
- In the tree a person who sees the screen no longer tells a built-in skill from their own by the icon. The folder page and the skill's own page say it.
- On a phone the cards of Home show no icon, so they do not say that a note is a skill, to anyone.

## Alternatives considered

- **The sparkle for the person's own skills too.** It says nothing about the folder's mark, and the app uses it for other things. Rejected.
- **Choosing the icon with `isInSkillsFolder`.** It would mark notes deeper in a `Skills` folder, which no assistant gets as a skill. Rejected.
- **An SVG `<title>` as the name.** It adds the word to the text of the link and shows a tooltip of its own. Rejected for a label.

## Related

- [Decision 0125: skills are a folder in the notes tree](0125-skills-as-a-folder-in-the-notes-tree.md)
- [Skills](../features/skills.md)
- [Design system](../features/design-system.md)
