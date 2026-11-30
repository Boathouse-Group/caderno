---
description: 'The skills every assistant gets and what each one does.'
tags: [demo, skills]
---

# Built-in skills

{{app}} comes with skills that every assistant gets, in every notebook. A skill is a set of instructions for your assistant: when to use it, and how to do the work. You find these in Settings, Skills, under Built-in skills. Back to the folder's MOC: [[Demo]].

## The built-in skills

| Skill                    | What it does                                                                                                                                 |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `using-the-notebook`     | How to read and write notes through the tools: start a session first, read only the section it needs, and never write over your changes.     |
| `note-conventions`       | How notes are named, structured, split and linked: one primary note per topic, a MOC per folder, smaller notes past about 15,000 characters. |
| `save-session-decisions` | What to do when you say "save this": each decision with the reason and the date, and the MOC's "Where the work is" rewritten.                |
| `session-start-playbook` | How to follow a folder's playbook at the start of a session, and how to write one. See [[Demo/Playbook]].                                    |
| `welcome-interview`      | Gets to know you with a few questions and saves an "About me" note, with only what you confirm.                                              |

They are written in English. Your assistant still answers in your language.

## Change a built-in skill

1. Open Settings, Skills.
2. Under Built-in skills, choose Edit on the skill. This makes your copy, a note in the Skills folder at the top of your notebook, and opens it.
3. Change the text and save. From then on, your assistants get your copy instead of the built-in one.

- To undo, choose Back to the default. Your copy goes to the Recycle bin, and your assistants get the built-in text again.
- When a newer default comes out, the skill's card says so. Your copy keeps your text: compare the two and decide.

## Add a skill for everything

A skill in the Skills folder at the top of your notebook applies to every conversation. There are two ways to add one:

- **In Settings, Skills**: under New skill, give it a name, say when your assistant should use it, choose Everywhere, and write the instructions.
- **Ask your assistant**: "Save this rule as a skill: answer me in short sentences." It writes the skill note for you.

A skill note starts with front matter:

```markdown
---
name: short-answers
description: Use in every conversation with me.
---

Answer in short sentences. Ask before you write a long note.
```

`name` is the skill's name, in lowercase with hyphens. `description` tells your assistant, in one sentence, when to use it.

For rules that apply to one project only, see [[How skills work]].
