---
date: 2026-11-30
origin: engineering (2026-11-30)
status: accepted
---

# 0133 A heading path chooses a repeated section

## Context

`read_note` and `edit_note` take a `section` argument: the text of one heading, without case. A heading text that appears twice was an error that asked for a unique one, and nothing let an assistant choose one of the two ([#64](https://github.com/Boathouse-Group/caderno/issues/64)). Repeated headings are normal: a `### Details` under each day of a log, the same parts in each meeting of a notes file, a template filled in more than once. The outline listed both headings with their lines, but no value from it could be passed back. The tool descriptions, the connector instructions and the built-in skills did not mention the case, and the work-arounds (the parent as `section` with `old_text`) were not obvious. One of them, `replace` on the parent without `old_text`, replaces the child heading too.

A section ends before the next heading of the same or a higher level, so a parent's section holds its children.

## Decision

- **`section` also takes a heading path, separated by `>` with a space on each side**, for example `2026-11-29 > Details`. Each part is matched as a whole value was before: the leading `#` removed, trimmed, without case.
- **An exact match of the whole value against one heading comes first.** A heading whose text holds the separator keeps working as before, and a value that names such a heading is never read as a path.
- **Each part of a path must be a heading inside the section of the part before it, at any depth.** Levels can be skipped: `Log > Note` reaches a `#### Note` under `## Day` under `# Log`. The parts keep the order of the headings.
- **A value that matches several headings lists each match with the value that chooses it and its line**, at most 20 and then the count of the rest, and says to pass one of them. A match that no value can choose alone is listed by its line, with the instruction to use `old_text` inside the nearest parent that a value chooses, or with no section.
- **The outline gives each heading the value to pass**: its text when that is unique, otherwise the path through the fewest parents, the nearest parents first, or none. The value is checked against the same matching, so it always chooses its own heading. In the text result it shows only when it differs from the heading text, under a server line that says what to pass; the structured `outline` has a `section` key on every heading, `null` when none chooses it.
- The `section` argument, the `read_note` and `edit_note` descriptions, the connector instructions and the built-in skills `using-the-notebook`, `note-conventions` and `save-session-decisions` say how to choose a repeated heading. The matching lives in `src/lib/markdown/sections.ts`.

## Consequences

- An assistant can read and change one of several sections with the same heading in any of the four edit forms (`append`, `prepend`, `replace` of the body, `replace` with `old_text`), with the value the outline or the error gives.
- Some headings have no value: two headings with the same full path, and a heading `X` directly under `A` when `A` also holds a `B` with its own `X`, because skipped levels let `A > X` reach both. These are reached with `old_text`, as the error and the outline say.
- A heading whose text holds the separator and repeats has no value, because its text cannot be a part of a path.
- The values come from the heading texts, so they change when a parent heading is renamed. An assistant reads the outline again after such a change, as it reads the version.

## Alternatives considered

- **Direct parents only** (each part the parent of the next). Fewer headings would be reached by two paths, but an assistant would need every level, including a level it does not care about, and a path would break when a level is added in between.
- **A line number or an index** (`Details #2`). Short, but it changes with every edit above the heading, so a value read before an edit chooses another section after it. A path survives edits elsewhere.
- **`/` as the separator.** It is common in heading text (dates such as `29/11`, "and/or"), so many headings would read as paths. A `>` with a space on each side is rare in headings.
- **Only a clearer error**, pointing to `old_text` in the parent. It works, but every edit of a repeated section would need a unique `old_text`, and an append to that section would have to replace its last line with that line and the new text.
