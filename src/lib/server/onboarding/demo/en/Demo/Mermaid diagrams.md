---
description: 'How a few lines of text become a diagram, with examples.'
tags: [demo, diagrams]
---

# Mermaid diagrams

Mermaid turns a few lines of text into a diagram. The text stays in the note, so you and your assistant can both change it. The browser draws the diagram when you open the note. Back to the folder's MOC: [[Demo]].

## How to make one

Write a code block whose language is `mermaid`:

````markdown
```mermaid
flowchart LR
    A[Idea] --> B[Note]
```
````

Or ask your assistant: "Draw this as a Mermaid diagram in the note." It writes the block for you.

## A flow

How a decision goes from a conversation to the notebook.

```mermaid
flowchart TD
    A[Conversation with your assistant] --> B{Did you decide something?}
    B -- Yes --> C[Your assistant saves it in a note]
    B -- Not yet --> A
    C --> D[You read and fix it in the browser]
    D --> E[The next conversation starts from the note]
```

## A sequence

What happens when you ask your assistant to start a session on this folder.

```mermaid
sequenceDiagram
    participant You
    participant Assistant
    participant Notebook
    You->>Assistant: Start a session on Demo
    Assistant->>Notebook: start_session
    Notebook-->>Assistant: MOC, folder skills, playbook
    Assistant->>Notebook: read_note Playbook
    Assistant-->>You: An answer with the context
```

## A map of this folder

```mermaid
flowchart LR
    MOC[Demo] --> W[Welcome]
    MOC --> M[Mermaid diagrams]
    MOC --> B[Built-in skills]
    MOC --> H[How skills work]
    MOC --> P[Playbook]
    P --> S[Skills/playbook]
```

## When a diagram helps

- A process: who does what, and in which order.
- The options of a decision, and where each one leads.
- A map of a project's notes.
- A plan with dates: Mermaid also draws timelines and Gantt charts.

## Tips

- Keep each diagram small. Two small diagrams read better than one big one.
- A diagram wider than the page scrolls sideways.
- When a diagram has a mistake, the note says it could not draw it and shows the text, so you can fix it.
- The full syntax is at mermaid.js.org.
