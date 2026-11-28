# Product overview

## Vision

The app is a markdown notebook that you share with your AI assistant. The assistant (Claude, ChatGPT, Cursor or any client that speaks MCP) reads and writes notes through a remote MCP connector. You see and edit the same notes in a web app. Boathouse Group, a Portuguese company, is behind the product. The product is called Caderno ([decision 0054](../decisions/0054-product-name-caderno.md)), and the name shown to users comes from configuration ([decision 0011](../decisions/0011-brand-from-configuration.md)).

The message is "you and your assistant, in the same notebook". In Portuguese it reads "tu e o teu assistente, no mesmo caderno".

## Who it is for

People who do long working sessions with an assistant and think through complex ideas: decisions on large work projects and big personal projects. The audience is less technical than the usual MCP crowd, so every flow has to be easy: connecting an assistant, choosing what it may see, finding a note again.

## What the notebook is for

- Sessions that run for days and need the same context each time.
- Ideas that grow into structured notes with links between them.
- A shared place where the assistant leaves its work and you correct it.

## What it is not

- A tool for quick notes. Capturing a line on the go belongs to other apps.
- A "memory" or RAG layer. The notebook holds notes you can read and edit, and the assistant fetches them on purpose. It does not silently index or inject content.
- A host for an assistant. The agent belongs to the user, and the product never runs LLM inference ([decision 0004](../decisions/0004-no-llm-inference.md)).
- A file store. There are no attachments and no image hosting ([decision 0005](../decisions/0005-no-attachments-text-visuals.md)).

## How it fits together

1. You sign in to the web app with a magic link ([sign-in](../features/sign-in.md)).
2. You connect an assistant. It goes through OAuth and you choose a name, read-only or read-write access, and all folders or some ([connections and OAuth](../features/connections-and-oauth.md)).
3. The assistant works through the tools of the [MCP connector](../features/mcp-connector.md). You see every change in the reader and can restore any version ([versions and activity](../features/versions-and-activity.md)).
4. You decide what stays invisible to assistants ([private folders and protected notes](../features/private-folders-and-protected-notes.md)) and what you share with other people ([folder sharing](../features/folder-sharing.md)).

## Openness

The code is AGPL-3.0 and fully open source ([decision 0001](../decisions/0001-agpl-3-open-source.md)). Running it at home is a first-class path ([self-hosting](../features/self-hosting.md)). A hosted service exists for people who prefer not to run it, and its limits are configuration ([plans and limits](../features/plans-and-limits.md)).

## Related

- [Glossary](glossary.md)
- [Architecture overview](../architecture/overview.md)
- [Notes and folders](../features/notes-and-folders.md)
- [Skills](../features/skills.md)
- [API tokens](../features/api-tokens.md)
- [Export and import](../features/export-import.md)
- [Visuals](../features/visuals.md)
- [Emails](../features/emails.md)
- [i18n](../features/i18n.md)
- [Design system](../features/design-system.md)
