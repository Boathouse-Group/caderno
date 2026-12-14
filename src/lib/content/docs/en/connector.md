# The connector

The connector lets an AI assistant (Claude, ChatGPT, Cursor, Claude Code, Gemini, Antigravity or any MCP client) read and write your notebook. You decide, for each connection, what it can see and do.

## Connecting

1. Copy your connector address: `https://<your address>/mcp` (on the notes page and in Settings).
2. In your assistant, add a custom connector (or MCP server) with that address. Use the address as it is, without a `/` at the end. Step-by-step guides: Claude, ChatGPT, Cursor, Claude Code, Gemini, Antigravity and Gemini Enterprise (see "Connect" in the menu).
3. Sign in, give the connection a name, and choose:
   - **Read only**, or **read and write**;
   - **All folders**, or only some.

Private folders are never visible to any assistant. Protected notes and folders can be read but never changed. You can see what each connection did, and revoke it, in Settings.

A folder other people share with you starts at the top of your notebook, and its icon shows that it is shared. To put it in one of your folders, open it on the site and choose "Move". In a private folder no assistant sees it. In a protected folder assistants can only read it.

Tools without OAuth (scripts, automations) can use an API token from Settings, sent as `Authorization: Bearer <token>`.

Assistants that ask for a client ID and a client secret (such as Gemini Enterprise) use an OAuth client you create in Settings, under Assistants and tokens. The secret is shown only once. Every sign-in through that client still goes through the connect page, where you choose what the assistant can see and do.

## What the assistant can do

| Tool                       | What it does                                                                            | Changes notes? |
| -------------------------- | --------------------------------------------------------------------------------------- | -------------- |
| `start_session`            | Finds the folder for a topic and returns its index note, its rules and its recent notes | No             |
| `read_note`                | Reads a note, its outline, or one section                                               | No             |
| `list_notes`               | Lists notes, filtered by folder, name, tag or date                                      | No             |
| `list_folders`             | Lists the folders the connection can see                                                | No             |
| `list_tags`                | Lists tags                                                                              | No             |
| `get_note_metadata`        | Front matter, tags, links, backlinks, size and dates                                    | No             |
| `search_notes`             | Full-text search with excerpts                                                          | No             |
| `list_skills`, `get_skill` | Your instructions for the assistant                                                     | No             |
| `write_note`               | Creates a note or replaces its content                                                  | Yes            |
| `edit_note`                | Appends, prepends or replaces text, in a section if needed                              | Yes            |
| `move_note`                | Moves or renames a note and updates links to it                                         | Yes            |
| `delete_note`              | Moves a note to the recycle bin                                                         | Yes            |
| `move_folder`              | Puts a folder others shared with you in one of your folders, or back at the top         | Yes            |
| `delete_folder`            | Deletes an empty folder or, if you ask, one with notes, which go to the recycle bin     | Yes            |

Every change to a note is kept as a version you can restore in one click, and deleted notes wait in the recycle bin.

## Examples to try

- "Save the decisions of this conversation in my notebook, in the Restaurant folder."
- "What did we decide about the restaurant location last time?"
- "Make a plan for my project and save it as a note."
- "Find my notes about the kitchen budget."
- "Move the note Ideas into the folder Archive."

## Limits and safety

- Writes can pass the version the assistant last read (`expected_version`): if you changed the note meanwhile, the assistant is told to read it again instead of overwriting your edit.
- Very long notes are returned in part; the assistant reads them by section.
- The product never runs AI on your notes. Your assistant's provider handles what the assistant reads under its own terms.

{{#if support|legal}}
## Support

{{#if support}}
Write to {{support}}.
{{/if}}
{{#if legal}}
See also the privacy policy and the terms.
{{/if}}
{{/if}}
