---
date: 2026-11-27
origin: product (PM requirement, 2026-11-27) and engineering (2026-11-27)
status: accepted
---

# 0066 One page width for every signed-in page, with fields sized by their content

## Context

The notebook view (note, folder, search, the recycle bin, "Shared with me") and a note's history used the site's content width, `max-w-7xl` (1280 px with its padding), as the header does. The settings used `max-w-4xl` (896 px), so moving from a note to the settings narrowed the page and left the header and the content at different edges. The PM asked for one maximum width on every signed-in page, with the settings' cards taking all of it, while text fields, choices and buttons keep a size that suits what is typed in them. The product owner was away, so the field sizes are the PM's assumption, recorded in the [log](../log.md).

## Decision

- **One page width.** Every signed-in page has the notebook's width: `max-w-7xl`, 1280 px with its padding (`px-4`, `sm:px-8`), centred, the same edges as the header. The settings layout (`src/routes/settings/+layout.svelte`) moves from `max-w-4xl` to `max-w-7xl`, so every tab has it (assistants and tokens, private and protected, sharing, skills, activity, sign-in, your data, plan and its cancel page, team and the team's note history, instance). The notebook view and a note's history already had it.
- **Cards take the page.** A card in the settings is as wide as the content column; nothing inside caps the cards.
- **Fields keep the width of their content.** Tokens in `theme.css` give named caps (`max-w-<name>`, Tailwind's `--container-*` namespace), set on each control by what is typed in it:
  - `field-code`, 6 rem (96 px): a code of a few letters (the country).
  - `field-number`, 10 rem (160 px): a number or a short choice of numbers (seats, months of a pause).
  - `field`, 28 rem (448 px): a name, an email address, a title, a VAT number, a folder chosen from a list, a file.
  - `field-long`, 42 rem (672 px): a sentence, an address on the web, or a list of them (a skill's description, redirect addresses, the instance's address, the allowed sign-up domains, a link to copy).
  - `choices`, 48 rem (768 px): a row of two or three choice cards, or of two fields side by side.
- **Buttons keep their own width**, as before. Under 640 px every field still takes the column, since the caps are only a maximum.
- **Out of scope.** The public pages (site, legal, guides), and the flows outside the app's pages that have their own narrow column: sign-in, the connect (consent) page, the setup wizard and the unsubscribe page.

## Consequences

- Moving between the notes and the settings keeps the page's edges; the header, the settings and the notebook line up.
- Paragraphs in the settings now run to the width of the page (about 150 letters a line at 1440 px), where before they stopped at 832 px. The PM did not ask for a measure for them; it is an open point for the owner.
- `ScopeFields` and `InstanceSettingsForm` carry the caps too, but they have no effect on the connect page and in the setup wizard, whose columns are narrower than the caps.
- `tests/e2e/page-width.e2e.ts` checks, at 1440 px, that every settings tab and the notebook's pages and a note's history are 1280 px wide at the same left edge, that a settings card takes the content column and that the fields stay within their caps, and runs axe on two settings tabs at 390 and 1440 px.

## Alternatives considered

- **Keeping the settings at 896 px.** The settings were the only signed-in pages narrower than the header, which the PM asked to remove.
- **Fields at the full width of the card.** At 1280 px a name field would be about 1100 px long for 60 letters, and a two-letter country field as wide as the page.
- **One cap for every field.** A country code and a list of addresses would get the same box; a cap by purpose is as simple to apply and reads better.
- **Capping the cards instead of the fields.** It would leave the cards at different widths from the page, which is what the PM wanted to remove.

## Related

- [Design system](../features/design-system.md)
- [Decision 0063: the notebook view and its sidebar](0063-the-notebook-view-and-its-sidebar.md)
- [Architecture overview](../architecture/overview.md)
