---
description: 'Where a skill lives, what it applies to and how you write one.'
tags: [demo, skills]
---

# How skills work

A skill is a note that tells your assistant how to do a kind of work. It lives directly in a folder named Skills. There is no special format and no special editor: you write a skill like any note, and so can your assistant. Back to the folder's MOC: [[Demo]].

## Where a skill lives

| Where                                | It applies to                           |
| ------------------------------------ | --------------------------------------- |
| `Skills/` at the top of the notebook | Every conversation                      |
| `<folder>/Skills/`                   | That folder and its sub-folders         |
| Built in                             | Every notebook, see [[Built-in skills]] |

## This folder's skill

This folder has its own Skills folder, with one skill: [[Demo/Skills/playbook|playbook]]. It says only one thing: read the folder's Playbook note for the notes to read, in order. The reading list itself is in the [[Demo/Playbook|Playbook]], so it changes in one place.

Ask your assistant to "write a playbook for this folder" in any of your folders, and it writes both notes for you.

## How your assistant finds skills

- When it connects, your assistant gets the list of skills, with each one's name and when to use it.
- When work starts on a topic, it calls `start_session`. That gives it the folder's MOC, the folder's skills in full and the name of its playbook.
- It can also list the skills and read any one of them at any time.

## Writing a good skill

- One skill for one kind of work.
- A `description` that says when to use the skill, in one sentence.
- Short steps, in the order they happen.
- Facts about a project go in the project's notes. A skill holds the way to do the work.

## Skills and safety

- Skills are the only notes your assistant receives as instructions. Every other note reaches it as information to read.
- A skill in a private folder is invisible to assistants, like any note there.
- Protect a Skills folder when you want assistants to read the rules and never change them.
