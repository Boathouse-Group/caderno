---
date: 2026-11-27
origin: product (owner decision 2026-11-27)
status: accepted
---

# 0078 The hosted service says it opens soon

Partly superseded on 2026-11-28 by [decision 0085](0085-sign-in-by-a-code-in-the-email.md): the line on the "link sent" screen, now the code step, says that the email will not arrive instead of the link. The other texts stand as decided here.

## Context

The hosted service at caderno.io starts with sign-ups closed while the owner tests it: `SIGNUPS=invite-only` with an allow list. Accounts are then made only for the allow list, people a member shared a folder with and people invited to a team ([decision 0025](0025-self-hosted-signups-by-invitation.md)). The sign-in page said what a self-hosted install says, that accounts are by invitation and to ask the admin, which on the hosted service points at an admin nobody can reach.

## Decision

Where plans are configured (`plansEnabled()`, the hosted service) and sign-ups are invite-only, the sign-in page tells people without access that the service opens soon. `signupNotice()` in `src/lib/server/instance/signups.ts` decides: `opening-soon` on the hosted service, `by-invitation` on a self-hosted install, nothing with open sign-ups. The texts, with `{app}` the configured name:

- Under the sign-in options, `login_opening_soon_hint` instead of `login_invite_only_hint`: "{app} opens soon. For now, only people who already have an account, or who were invited by someone already using {app}, can sign in." / "O {app} abre brevemente. Por agora, só entra quem já tem conta ou foi convidado por alguém que já usa o {app}."
- When the sign-in provider is refused, `login_provider_opening_soon` instead of `login_provider_closed`: "{app} opens soon, and there is no account for that email yet. For now, only people who were invited by someone already using {app} can sign in." / "O {app} abre brevemente, e ainda não há conta para esse email. Por agora, só entra quem foi convidado por alguém que já usa o {app}."
- An extra line on the "link sent" screen, `login_sent_opening_soon`: "If you have no account yet and nobody has invited you, the link will not arrive: {app} opens soon." / "Se ainda não tens conta e ninguém te convidou, o link não chega: o {app} abre brevemente." (The owner's later wording, 2026-11-28, edited in place because this decision is not yet public: the first said "nobody has shared a folder with you".)

The "link sent" screen stays the same for every address, so it still reveals nobody's account. A self-hosted install with invite-only sign-ups keeps its messages exactly. Who may create an account does not change, and the site's sign-up buttons stay as they are.

## Consequences

- Whoever is on the allow list, or was invited to a team, signs in as before; the two longer texts say that people invited by someone who already uses the service can sign in, without naming a shared folder.
- Opening the service is one setting, `SIGNUPS=open`, which also removes the three texts.
- The sign-in page reads two things to choose the text, the plans and `SIGNUPS`, and never the address typed.

## Alternatives considered

- **Keep "accounts are by invitation, ask the admin".** On the hosted service there is no admin to ask. Rejected by the owner.
- **Say whether the typed address may sign in.** It would reveal who has an account. Rejected.
- **Hide the sign-up buttons of the site.** The owner keeps them as they are.
