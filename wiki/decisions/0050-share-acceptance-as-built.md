---
date: 2026-11-26
origin: engineering (2026-11-26), building decision 0049
status: accepted
---

# 0050 How share acceptance is built

## Context

[Decision 0049](0049-share-acceptance-and-fifth-milestone-answers.md) makes every share wait for the recipient's yes, tells the recipient by a service email, shows the sharer the state, and keeps a declined folder quiet for 30 days. It leaves open whether an account created through a share's invitation counts as a yes, where the decline is remembered, what happens to shares made before the rule, and how the rest of the app (mounts, connections, plan limits, deleting a folder) treats a share that waits.

## Decision

- **A share has a state**: `pending`, `accepted` or `declined` (`share.status`, with `responded_at`). The sharer's page shows four labels: waiting for sign-up (pending, no account yet), waiting for an answer, accepted, declined.
- **Only an accepted share is mounted.** `listMounts` reads accepted shares only, so the notebook, the folder pages, the workspace module, search, tags, skills, `start_session`, the connector instructions and every connection's scope see nothing of a share that waits or was declined. A connection or token cannot be given a folder that is not accepted (`attachFolders`). The mount name is chosen when the share is accepted and cleared when it is declined.
- **Creating an account is not a yes.** A share made before the account existed becomes pending for that account when it is created (`attachPendingShares`), and the person accepts or declines it under "Shared with me". Signing up from the invitation email proves the address, not that the person wants that folder, its notes and its skills in their assistant. The new account still counts as an accepted invitation for the sharer's plan, as before.
- **The service email is S1**, sent when a share is made for an account: its subject names the sharer and the folder, its body says what the access allows and that nothing reaches the notebook or the assistant before a yes, and its one button opens `/shared`. It goes once per share and moment it was made (key `S1:<share>:<created_at>`). An address without an account gets the existing invitation email, which now says to accept the folder after signing in.
- **A decline is remembered per folder and address** in `share_decline`, outside the share, so it survives the sharer stopping the share. Sharing that folder with that address again within 30 days (`DECLINE_QUIET_DAYS`) creates the share again as pending but sends no email; the sharer's page says so. A declined share shared again is the same row, back to pending. The memory goes with the folder (cascade).
- **Accepting the share and accepting its skills stay two steps.** Skills of a share can only be accepted once the share is accepted.
- **Existing data**: migration `0013` marks every share that already reached an account as accepted (they were immediate before), dated by the moment they were made. Shares still waiting for a sign-up stay pending.
- **A declined share counts like the others** for the plan's limit on shared folders and still blocks deleting the folder, until the sharer stops it from their sharing page; the sharer sees it and controls it.
- **The rate limits on shares are unchanged** (30 an hour per owner, 3 an hour to the same address), whether an email goes or not.
- **The notebook tells the person**: `/notes` shows how many folders wait for an answer, with a link to "Shared with me".

## Consequences

- No path places someone else's folder, notes or skills in a person's notebook or assistant without that person's click.
- A person invited by email signs up and then accepts: one more step than before, on the page the invitation points to.
- The sharer learns that a share was declined. A person who prefers not to say no can leave it pending.

## Alternatives considered

- **Counting the sign-up as a yes for the shares of that email**: one step less, but an account made for another reason, or by someone else at the same address, would receive folders and skills unasked.
- **The decline date on the share row**: simpler, but stopping and sharing again would forget it and send the email the person asked not to get.
- **Hiding a declined share from the sharer**: kinder to the recipient, but decision 0049 asks the sharer to see the state.
