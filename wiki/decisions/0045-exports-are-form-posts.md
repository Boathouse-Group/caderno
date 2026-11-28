---
date: 2026-11-26
origin: engineering (end-to-end security review 2026-11-26)
status: accepted
---

# 0045 Notebook and team exports are form posts from the site

## Context

The notebook zip, the team space zip and the team audit log were GET links, built in memory on each request. An `<img>` or a link on another site aimed at a signed-in admin made the server build them, and each team export wrote `space_exported` or `audit_exported` into the audit log.

## Decision

- `/export/notebook.zip`, `/settings/team/space.zip` and `/settings/team/audit.csv` answer only POST. The buttons are forms, so the cross-site check of `handleCsrf` refuses posts from other sites, and a GET answers 405.
- Each export counts against `export_user` (10 an hour per person, [decision 0040](0040-rate-limits-in-postgresql.md)); a refused one comes back to its page with the plain message.
- The single-note export stays a GET link: it builds one file and writes nothing.

## Consequences

- An export can no longer be linked from elsewhere, an email included.

## Alternatives considered

- **Keeping GET with a check on `Sec-Fetch-Site`.** Older browsers do not send it.
