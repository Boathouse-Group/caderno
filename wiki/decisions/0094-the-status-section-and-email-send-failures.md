---
date: 2026-11-28
origin: product (owner plan for the Admin tab, 2026-11-28)
status: accepted
---

# 0094 The status section, email send failures and the last dump

## Context

The admins want to see at a glance whether the service is healthy: which version runs, whether the database answers, whether last night's dump happened, whether emails fail, and how much the service is used. Only sent emails were stored, and the dump runs outside the app.

## Decision

- **The version** is `APP_VERSION`. The image sets it from the build argument CI already passes for Sentry (`SENTRY_RELEASE`, the commit); `pnpm dev` shows "dev", a build without it "Unknown".
- **The database**: up with its size (`pg_database_size`), or "Not answering".
- **The last dump** comes from a small table of operations outside the app, `operation_run` (kind, finish time, bytes). The hosted service's nightly dump job inserts one `db_dump` row after each dump that passed its `pg_restore` check; a failed insert leaves the dump as it is. No line for the volume backups in v1.
- **Email send failures are stored** in `email_failure`: the kind (`sign-in`, a flow id, `admin-change`…), the time, and the SMTP reply code or the error's class (`EAUTH`, `ECONNECTION`…). Never the recipient, subject, body or the error's message, which can hold the address. The tab shows the last 20. The tick's `retention` step deletes rows older than 30 days ([decision 0076](0076-expired-personal-data-deleted-by-the-tick.md)).
- **Totals**: accounts (without team spaces' own), accounts active in the last 7 days (a session used or an assistant call), live notes, storage, active connections.

## Consequences

- Every `sendMail` names its kind.
- The dump job needs the app's migration `0016` before its insert succeeds.

## Alternatives considered

- **Reading the failures from Sentry.** Off on self-hosted installs by default, and not in the tab.
- **Reading the dump's time from the dump volume.** The app has no access to it, and must not.
