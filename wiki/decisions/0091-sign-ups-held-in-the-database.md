---
date: 2026-11-28
origin: product (owner plan for the Admin tab, 2026-11-28)
status: accepted
---

# 0091 Who may sign up is held in the database

## Context

Who may sign up came from `SIGNUPS` and `SIGNUP_ALLOW`, set in the environment (the hosted service) or the settings file (the setup wizard and the Instance tab, [decision 0023](0023-settings-file-and-restart.md)). Changing it meant a new deployment or a restart, and the Admin tab must change it on the hosted service at once.

## Decision

- **The database is the source of truth**: `instance.signups` (`open` or `invite-only`) and `instance.signup_allow`, saved from the Admin tab's Sign-ups section with its row in the admin log (the mode and the number of entries, not the addresses).
- **`SIGNUPS` and `SIGNUP_ALLOW` give only the first value**, used until an admin saves; the section says when the values still come from the configuration. The setup wizard still asks, and its answer is that first value.
- **Every rule reads the value in force** (`signupSettings` in `src/lib/server/instance/signups.ts`): who may create an account (`mayCreateAccount`), whether a sign-in email goes out, and the sign-in page's notices ("opens soon" on the hosted service, "by invitation" on a self-hosted install, [decision 0078](0078-the-hosted-service-says-it-opens-soon.md)).
- **The self-hosted settings section has no sign-up fields**; it keeps the configured first value in the settings file as before.

## Consequences

- A change takes effect on the next request on every instance, without a restart.
- Setting `SIGNUPS` later changes nothing once an admin saved; the tab is where to change it.

## Alternatives considered

- **Keeping the environment as the source with the tab writing the settings file.** The hosted service has no settings file, and every change would restart the app.
