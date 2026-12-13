---
date: 2026-12-13
origin: product (owner decision 2026-12-13)
status: accepted
---

# 0159 The hosted service keeps a copy of its logs

## Context

The logs of the app, the database and the dump jobs stay on the server where each process runs, and go away with it. Sentry gets the warnings and errors of the app ([decision 0087](0087-error-reports-and-server-logs-in-sentry.md)). It does not get the `info` lines, what a process writes when it dies, or the logs of the database. After the loss of a process or of a server, nothing explains the minutes before it.

## Decision

1. **The hosted service keeps a copy of its logs on another of the company's servers, for 14 days.** No new company receives them. The copy is on an encrypted volume and has no backup.
2. **The detail lines of a failed query stay out.** The collector drops the `DETAIL`, `CONTEXT`, `QUERY` and `STATEMENT` lines of PostgreSQL and their continuation lines before it stores or sends anything. The app already leaves the parameters of a failed query out of its own lines (`src/lib/server/log-errors.ts`).
3. **The privacy policy names the copy.** It can contain the internal identifier of an account, a name or an email (the subject of an invitation has them), the paths of notes, and the names of folders and connections. These are the common cases: the subject of an email can also name a team or a company. The policy says that the copy is deleted within 15 days, because the store deletes whole days. After the deletion of an account the copy can hold its data until then, and the policy and the account deletion page say so under what stays.

4. **The policy goes first.** The copy starts only when the release with these sentences runs on the hosted service.

A self-hosted install keeps its logs as its admin decides.

## Consequences

- The logs of a process can be read after the process or its server is gone.
- The first line of a PostgreSQL error stays, and it can quote a value.
- The setup code and the emails written to the log when there is no mail server would reach the copy too ([decision 0087](0087-error-reports-and-server-logs-in-sentry.md) keeps them out of Sentry). The hosted service writes neither: its setup is complete, and it always has a mail server.
- No email goes to the users about this change. The owner decided it.
- The 15 days apply to the copy. The log files on the server stay until they rotate or the process is replaced.

## Alternatives considered

- **The `info` lines in Sentry too.** Nothing new to run, but some of them say what a person did, against decision 0087, and the logs of the database would still be missing.
- **No copy.** Nothing new to keep, and nothing to read after a server is lost.
