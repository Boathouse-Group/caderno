---
description: 'What {{app}} is, what it is for and how you work in it with your assistant.'
tags: [demo, start-here]
status: example
---

# Welcome

{{app}} is a markdown notebook that you share with your AI assistant. Your assistant reads and writes notes through a connector. You read and edit the same notes here, in the browser. This Demo folder shows what a note can do, and you can delete it whenever you like.

## What the notebook is for

- Work that runs for days or weeks and needs the same context in every conversation.
- Decisions you want written down, with the reason and the date.
- Ideas that grow into several notes that link to each other.

At the end of a long conversation, ask your assistant to save what you decided. In the next conversation, it reads the notes as you left them.

## The notebook and your assistant's memory

Many assistants keep a memory of their own. It is good for small facts about you, such as your name or the language you prefer. The notebook does a different job: it holds the work itself.

|                    | Your assistant's memory                 | This notebook                                                                                                                     |
| ------------------ | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Who reads it       | That one assistant                      | You, and every assistant you connect                                                                                              |
| What it holds      | Short facts the assistant chose to keep | Long notes, in folders, with links                                                                                                |
| How you check it   | In that assistant's settings            | Here, as notes you read and edit                                                                                                  |
| When it is used    | When the assistant decides              | When the work needs a note, and your assistant reads it on purpose                                                                |
| Changes            | It depends on the assistant             | Every change is a version that says where it came from: which of your assistants, the site, or a person you share the folder with |
| Taking it with you | It depends on the assistant             | Export all your notes as markdown, at any time                                                                                    |

## Why keep the work here

- **You see everything.** Every note your assistant writes is here. Open it, fix what came out wrong and add what is missing.
- **One notebook, any assistant.** Claude, ChatGPT, Cursor and other assistants that accept remote connectors read the same notes. A new assistant does not start from zero.
- **You can go back.** Every change is a version. Restore an earlier version from History, and a deleted note from the Recycle bin.
- **You decide what assistants see.** Each connection can read only, or read and write, in all folders or only some. A private folder is invisible to every assistant. A protected note can be read but never changed by an assistant.
- **Rules that last.** Skills are notes with instructions for your assistant. You write a rule once, and your assistants get it in every conversation. See [[How skills work]].
- **Your notes stay yours.** They are plain markdown, the code is open source, and Settings, Your data exports all your notes.

## Start in three steps

1. **Connect your assistant.** The steps on Home show your connector link and a guide for each assistant. Both are also in Settings, Assistants and tokens.
2. **Ask it to save something.** For example: "Save the decisions of this conversation in my notebook."
3. **Open the note here.** Read it and fix it. Your assistant sees your changes next time.

## Try it with this folder

Once your assistant is connected, paste one of these sentences into a conversation:

- "Start a session on the Demo folder." Your assistant reads the folder's MOC, [[Demo]], and its [[Demo/Playbook|Playbook]] before it answers.
- "Get to know me." Your assistant asks a few questions, one at a time, and saves a note about you, "About me", with only what you confirm.
- "Save this rule as a skill: answer me in short sentences." Your assistant saves a skill, and from then on your assistants get it in every conversation. You find it in Settings, Skills.
- "Draw the steps of my current project as a Mermaid diagram in a new note."

## What a note can hold

- **Front matter**: the block between two `---` lines at the top of a note. This note has `tags: [demo, start-here]` and `status: example`. The tags show under the title, and the other keys under Properties, above the text.
- **Tags**: the words in the front matter's `tags`, or a word after `#` in the text. They show under the title, and your assistant can list the notes with a tag.
- **Links**: two square brackets around a note's name link to it, like [[Mermaid diagrams]]. When you rename or move a note here, the links to it in your notebook follow. When an assistant moves a note, only the links in notes it may change follow.
- **Tables**, like the one above.
- **Task lists**: a line that starts with `- [ ]` is a task, and `- [x]` is a done one.
- **Diagrams**: a Mermaid block becomes a diagram. See [[Mermaid diagrams]].

Notes hold text only. There are no attachments, and images from other sites are not loaded.

## This folder

- [[Demo]]: the folder's MOC, its map of content.
- [[Mermaid diagrams]]: how to draw diagrams and when they help.
- [[Built-in skills]]: the skills every assistant gets, and how to add your own.
- [[How skills work]]: skills, and the Skills folder of a project.
- [[Demo/Playbook|Playbook]]: what your assistant reads at the start of a session on this folder.

## When you are done

Delete the folder: choose Demo above this note's title, then Delete folder. Its notes go to the Recycle bin, and the folder is not created again. Until then, these notes do not count toward any note limit.
