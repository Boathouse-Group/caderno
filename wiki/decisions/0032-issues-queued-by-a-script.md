---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---

# 0032 Issues of the opt-in lists are queued by a script and sent by the app

## Context

Flow H has two opt-in lists, news and versions with security notices ([emails](../features/emails.md)). Their issues are written by people, never generated. They need the same delivery as every other email: the person's language, consent, the unsubscribe link with its one-click headers, the layout, once per person.

## Decision

- An issue is two markdown files, one per language, each with front matter (`subject`, and optionally `button` with `url`).
- `scripts/send-issue.ts` checks the files and prints how many people are on the list; with `--send` it stores the issue in `email_issue`. It needs only `DATABASE_URL` and runs from a checkout or inside the image.
- The app's scheduler sends each unfinished issue in batches of 200 per tick through the same `sendFlowEmail` as every flow, keyed `H1:<issue id>` or `H2:<issue id>`, and marks it complete when everyone on the list has it. The markdown goes through the note renderer, so the HTML is sanitised. The audience is the issue's list (marketing consent for news, the releases opt-in for releases), whatever the category configuration says: H1 and H2 cannot be overridden. A recipient that keeps failing is given up after five attempts, so an issue never stays open for ever.

## Consequences

- Sending an issue needs no admin page and no new credentials: whoever can reach the database can send.
- The send is spread over a few minutes for a large list, and a person who opts in during that time also gets the issue.

## Alternatives considered

- **A script that sends over SMTP itself**: it would repeat the layout, the consent rules and the unsubscribe links outside the app.
- **An admin page**: the hosted service has no admin role today.
