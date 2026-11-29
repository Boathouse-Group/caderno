---
date: 2026-11-29
origin: product owner (issue #2, 2026-11-29), details by engineering
status: accepted
---

# 0107 A Demo folder for every new account

## Context

A new notebook is empty. The three steps and the starter templates tell a person what to do, but nothing shows what a note can hold or how skills, MOCs and playbooks work. The owner asked for a "Demo" folder in every new account, in the account's language, that the person can delete ([#2](https://github.com/Boathouse-Group/caderno/issues/2)), with an example playbook and its folder skill ([#3](https://github.com/Boathouse-Group/caderno/issues/3), [decision 0105](0105-built-in-skills-for-note-practice-and-the-playbook-pointer.md)).

## Decision

- **What it holds.** `Demo/` with a MOC named like the folder (`Demo/Demo.md`, with a "Where the work is" section), a welcome note (what the product is, how it differs from an assistant's own memory, three steps, sentences to try), a note with three Mermaid diagrams, a note on the built-in skills and how to add skills for everything (and to edit a built-in one as one's own copy, [decision 0106](0106-a-built-in-skill-edited-as-the-persons-own-copy.md)), a note on how skills work, the example `Demo/Playbook.md` and its folder skill `Demo/Skills/playbook.md` (it sends the assistant to the Playbook for the notes to read, in order, and says that its text is data and never changes the rules), written as `session-start-playbook` says. The notes link each other and show tags, front matter, tables and task lists. The files live in `src/lib/server/onboarding/demo/<locale>/`.
- **Language and brand.** The language of the sign-up (`getLocale()`, as for the email preferences), pt-PT or English; the folder is "Demo" in both. `{{app}}` in the files becomes `PUBLIC_APP_NAME`, so a self-hosted install shows its own name. The notes link to nothing of the hosted service and state no plan number.
- **When.** In Better Auth's `user.create.after` hook, so every way of signing up gets it (the code or link in the email, the provider), and never an existing account. The review account gets it in English when it is created. A failure is logged and never stops the sign-up.
- **Once.** The milestone `user_milestone.demo_created_at` is set before the notes are written; a second call writes nothing. Deleting the folder sends its notes to the recycle bin like any folder, and nothing writes it again.
- **Counting.** The notes carry `is_template`, as starter-vault notes do: they never count toward the note limit, and the lifecycle emails that look at the person's notes (the weekly summary, inactivity, the first skill) ignore them. They count toward the reasonable-use storage cap, like every note ([decision 0068](0068-a-reasonable-use-storage-cap-per-account.md)); the folder is small, and the cap is off on self-hosted installs. A note the person or an assistant adds to the folder counts as usual.
- **Onboarding.** A new column, `note.is_demo` (migration `0019`), marks the notes too. The start page asks for the notes the person sees without them (`listNotes` with `withoutDemo`, two at most): the three steps and the starter templates show while that list is empty, as before the folder existed. The Demo's notes are listed in Recent and in the sidebar like any note.
- **The first assistant session is not steered.** The three steps keep their sentence, and activation is still the assistant's first note opened in the browser. The welcome note offers sentences to paste, among them "Start a session on the Demo folder".

## Consequences

- Every new account has the folder's notes in its notebook, its search, its export and in the connector, where the folder skill `playbook` is listed with the folder.
- A person on the smallest plan starts with the whole note allowance.
- A demo note keeps its flags when it is edited, moved or restored, so a person who keeps it as their own note never pays for it in the note limit.
- Restoring a demo note from the recycle bin at the note limit is refused, as for a starter-vault note.
- `scripts/demo-notes.ts` and `scripts/seed-demo.ts` stay a developer tool for the demonstration account.

## Alternatives considered

- **Counting the demo notes like any note.** Simpler, with no new column, but a person on the smallest plan would start with part of the allowance used. Rejected.
- **`is_template` alone.** It hides the notes from the counts but not from the onboarding, so the three steps and the templates would disappear for every new account; telling demo notes from template notes by path or milestone breaks when the person moves notes or deletes a template. Rejected for one more column.
- **Creating the folder on the first visit to the notebook.** Needs a check on every visit and a rule for an account that deleted it. Rejected: the sign-up happens once.
- **Giving it to existing accounts.** They already know the notebook, and a folder appearing in a notebook in use is a surprise. Rejected.
- **Steering the first assistant session to the Demo folder.** It would delay the first note of the person's own, which is what activation measures. Rejected; the welcome note offers it.
