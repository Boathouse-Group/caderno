---
date: 2026-12-14
origin: product (2026-12-14), details by engineering
status: accepted
---

# 0168 A rollback turns hidden shares into invitations

## Context

A person can put a folder that other people shared in a private folder, where assistants do not see it, or in a protected folder, where they only read it ([decision 0164](0164-a-shared-folder-has-a-place-in-the-recipients-folders.md)). 1.9.0 runs on the schema with the places and does not read them. A test of 1.9.0 on that schema showed the result of a plain rollback: assistants found and read a share that was in a private folder, and wrote in one that was in a protected folder.

## Decision

**A rollback to 1.9.0 or older has a required step: one command on the database turns each accepted share in a private or protected folder back into an invitation.** It runs after the app stops and before the older release starts ([rollback](../operations/rollback.md)).

- **Which shares.** Those whose folder is private or protected, by its own mark or by one of a folder above it. All other shares stay accepted.
- **What the invitation loses.** The name in the recipient's notebook, the date of the answer and the acceptance of the skills. The older release gives the first two again when the person accepts.
- **What it keeps.** The place. The older release does not read it, and after the next upgrade an accepted share is in the same private or protected folder again, so the person's links to it work and assistants do not see more than before.
- **No notes change**, and nothing changes for the owner except that the share waits for an answer.
- **It is one statement of SQL on the page**, for `psql` in the database's container. It needs no image of either release.

## Consequences

- The older release cannot hide the share after the person accepts the invitation there. The page tells the operator to say so to the people concerned.
- The app is down between the command and the start of the older release. A rolling update would let the newer processes take one more placement after the command.
- `src/lib/server/sharing/rollback-step.spec.ts` reads the command from the page and proves it, so the page and the test cannot differ.
- The other limits of a rollback are on the page and have no step.

## Alternatives considered

- **Only write the limits on the page.** The content that a person hid from assistants would be open to them after a rollback. Rejected.
- **No places in private or protected folders in this release.** No step would be necessary, but it changes a decision on the feature for a case that is rare. Rejected.
- **A script in the image.** The command would need a container of the newer release while the older one is already set in the configuration. Rejected.
