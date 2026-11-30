---
date: 2026-11-30
origin: engineering (production report from claude.ai, 2026-11-30)
status: accepted
---

# 0130 Structured content repeats the text result

## Context

Every tool returns a text result and structured content. The [connector page](../features/mcp-connector.md) said both hold the same data, but the code did not do that. The structured content of `read_note` had only `path`, `version` and `updatedAt`, without the note text. `get_skill` had no skill body, and `start_session` had only paths, without the rules, the index note or the skills index. `move_note` had no line about the links it left.

In a claude.ai chat, `read_note` gave the assistant only `path`, `version` and `updatedAt`, for a whole note and for a section. `outline=true` and `search_notes` worked, because their structured content holds the headings and the hits. Claude Code gave the full text. The tools declare no output schema, so claude.ai gives the model the structured content whenever a result has one, and leaves out the text. The tests read only the text result, so they did not see the gap. The gap was there from the first commit of the repository.

## Decision

- **The structured content of every tool has a `text` key that holds the text result**, exactly: the server's lines, the fences of [decision 0039](0039-other-peoples-text-reaches-assistants-as-data.md) and the note text. The typed keys stay next to it. A client that reads only the structured content gets all that a client that reads only the text gets, and with the same fences.
- The helper that builds every tool result adds the key, so a new tool cannot leave it out.
- `src/lib/server/mcp/structured-content.spec.ts` calls every tool through an MCP client and requires `structuredContent.text` to equal the text result. Its list of calls must name every tool, so a new tool fails the test until it is added. It also reads a whole note and a section and looks for the note text in the structured content.

## Consequences

- claude.ai and other clients that prefer structured content get the note text, the skill bodies and the session.
- A client that gives the model both parts gets the text twice. The cut of `read_note` at 100 000 characters stays as it is.
- The fences protect the note text in both parts.

## Alternatives considered

- **No structured content.** The tools declare no output schema, so the protocol does not require it. But `write_note` uses it inside the server, `search_notes` tests read it, and typed keys help clients that use them.
- **Only the missing keys** (the note content, the skill body, the session parts). Each tool would need its own keys and its own check, and a new tool could again leave data out. The note text would also go into the structured content without its fence.
