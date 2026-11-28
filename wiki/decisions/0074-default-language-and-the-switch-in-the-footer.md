---
date: 2026-11-27
origin: product (owner's decision, 2026-11-27) and engineering (2026-11-27)
status: accepted
---

# 0074 The default language, and the language switch in the footer

Corrected in place on 2026-11-27, because it had not reached `main` yet: the switch became a menu of links, and the language is stored only when the person chooses it. Once this decision is on `main`, a change means a new decision ([AGENTS.md](../../AGENTS.md)).

## Context

The language came from the switch's cookie, else from the browser's Accept-Language header through Paraglide's `preferredLanguage` strategy, else `en`. That strategy matches a browser tag only when the whole tag or its bare language is one of the app's locales, and the Portuguese locale is `pt-pt`: a Brazilian browser (`pt-BR,pt;q=0.9,en-US;q=0.8`) or one that sends only `pt` opened the site in English. The switch itself was two buttons, EN and PT, in the header ([decision 0072](0072-one-header-on-every-page.md)), and a third language would have needed a third button and a change to the component. In the browser, Paraglide's `getLocale()` also wrote the first language it resolved to the cookie, so a first visit stored a language nobody had chosen.

## Decision

- **Default language (owner's decision).** Someone who has not chosen a language sees the site in the browser's language when it is one of the app's: any Portuguese browser, whatever its region (`pt`, `pt-PT`, `pt-BR`, `pt-AO`…), opens in `pt-pt`. A browser that asks for none of them opens in English, the base locale. The browser's order and weights are kept: `de-DE,pt;q=0.8,en;q=0.7` opens in Portuguese, `en-GB,en;q=0.9,pt-PT;q=0.8` in English, and a range with `q=0` is never taken.
- **Stored only when chosen (owner's decision).** On every visit the order is the stored choice, then the browser's language, then English. Nothing is stored on a first visit or while browsing: only a choice in the switch stores the language, in the `PARAGLIDE_LOCALE` cookie set by `/locale`, and, for a signed-in person, the email language (`email_preference.locale`) that `hooks.server.ts` updates from the cookie. The stored choice always wins over the browser.
- **Built on Paraglide's strategies.** The strategy is `['cookie', 'preferredLanguage', 'baseLocale']` in `vite.config.ts`, and the server decides the language.
  - On the server, `hooks.server.ts` passes the request through `withOurLocales` (`src/lib/locale.ts`) before `paraglideMiddleware`: each Accept-Language range whose language is one of the app's is replaced by that locale, its weight kept (`pt-BR;q=0.9` becomes `pt-pt;q=0.9`), and Paraglide's own `cookie` and `preferredLanguage` strategies do the rest: the cookie first, the weights, `q=0`, the `Vary: Cookie, Accept-Language` header. The language of a tag is read with `Intl.Locale`, so any future locale matches its regions the same way.
  - In the browser, `src/hooks.client.ts` replaces `getLocale()` through Paraglide's `overwriteGetLocale` with the language the server rendered, read from `<html lang>`. The page never switches to another language from `navigator.languages` when it hydrates, and Paraglide's own resolution, which calls `setLocale` and writes the cookie the first time, never runs. Nothing in the app calls `setLocale`.
- **The switch is in the footer**, on every page, in both variants of `SiteFooter.svelte`: the full footer's bottom row, after the logo and the line, and the short footer's row, after the legal links. The header no longer has it, on any width; the phone menu holds only the other items, and the setup wizard signed out has no menu button, since its menu would be empty.
- **A menu of links (owner's decision).** The visible label "Língua" / "Language" sits next to a button that shows the current language and a down arrow ("Português ▾", "English ▾"). The button opens a list of the languages, each one a link, the current one marked. One click opens, another chooses.
  - It is a disclosure, a native `<details>` whose `<summary>` is the button, inside a `<nav>` named by the label: the disclosure pattern for navigation, with no ARIA `menu` role, which would promise arrow-key behaviour. The browser exposes the open state. The button is named by the label and its own text ("Língua Português"), so its name holds its visible text (WCAG 2.5.3).
  - One option per locale of Paraglide's `locales`, each named in its own language by `Intl.DisplayNames` and marked with `lang` and `hreflang`. A language with one variant shows no region ("Português", "English"); once a language has two variants each shows its region ("Português (Portugal)", "Português (Brasil)"), by `languageName` in `src/lib/locale.ts`. A new locale needs no change in the component.
  - The current language has `aria-current="true"`, a check mark and the `selection` background, so it is never marked by colour alone.
  - The list opens upwards, since the switch sits at the bottom of the page: from its left edge on a phone, where the footer is stacked, and from its right edge from 640 px, where the switch ends its row. It is drawn like the header's phone menu (a `surface` card with a 1 px `line` border, the card radius and the soft shadow), its rows 44 px tall on a phone and 40 px from 640 px, with the theme's focus ring.
- **With and without JavaScript.** Each language is a link to `/locale?locale=<locale>&back=<path and query>`. `/locale` (a `GET` endpoint) stores the cookie and redirects back to that path of this origin (`backTo`, `src/lib/notes/sidebar.ts`), anything else going to the notes; an unknown language stores nothing. The links carry `data-sveltekit-reload`, so the client router never handles them and the new page loads in full, in the new language. Without scripts the disclosure opens and the links work natively, with the keyboard too (Tab, Enter or Space on the button, Tab to a language, Enter). Once scripts run, Escape closes it and gives the focus back to the button, and a click outside closes it.
- **A choice made here.** `/locale` stores nothing when the browser says the request came from another site (`Sec-Fetch-Site` of `cross-site` or `same-site`), and still goes back; a request from this site, a typed address, a bookmark or a browser without Fetch Metadata is stored.

## Consequences

- Emails, sign-up and SSR keep their logic: a sign-up stores `getLocale()` of its request, now `pt-pt` for any Portuguese browser; an email sent in a request uses that request's language; scheduled emails use the stored one. URLs carry no language, as before. The email language of a signed-in person now follows only a language they chose, since the cookie exists only then.
- `<html lang>` is written from the locale by `languageTag` (`Intl.Locale`), which also gives each link its `lang` and `hreflang`.
- The messages `nav_language_en`, `nav_language_pt` and `nav_language_submit` are gone; `nav_language` is the label. The form post to `/locale` is gone; `/locale` stays open during setup in `hooks.server.ts`, since the wizard shows the footer too.
- Partly supersedes [decision 0072](0072-one-header-on-every-page.md): the header no longer carries the language switch. The rest of that decision stands.
- Unit tests: `src/lib/locale.spec.ts` runs requests through `withOurLocales` and `paraglideMiddleware` (`pt-BR`, `pt-PT` and `pt` give `pt-pt`, `en-US` and `de-DE` give `en`, the weights and `q=0` hold, and the cookie wins) and checks the names with and without a region; `src/routes/locale/locale.spec.ts` checks `/locale`. End-to-end, `tests/e2e/site.e2e.ts` checks the switch in both footers and never in the header, the mouse, the keyboard, Escape, a click outside, a page without JavaScript, the current mark, the phone layout, that a first visit stores nothing and a choice does, and the default for Playwright's browser locales.

Assumptions, the most conservative option each time, for the owner to confirm:

- **The current language is a link too.** Choosing it stores it, which is a choice the person made; nothing else changes.
- **No close on focus leaving.** Tabbing out of the open list leaves it open, as a native disclosure does; closing on focus loss can swallow a click on a link in some browsers.
- **A link from another site never chooses the language**, through `Sec-Fetch-Site`.
- **The button's look** is that of a secondary button (`line-strong` outline, `surface`, 14 px semibold), `selection` while open, and the arrow turns over when the list opens.

## Alternatives considered

- **A custom server strategy reading Accept-Language:** Paraglide runs custom server strategies before the cookie, so it would have to read the cookie itself, and the responses would lose `Vary: Accept-Language`. Rewriting the header keeps Paraglide's own parsing and order.
- **Renaming the locale to `pt`:** it would change the message files, the stored email languages and the cookie's values, for a matching problem the header rewrite solves.
- **The ui-sdk Select:** it opens only once hydrated, so the switch would not work without scripts.
- **A native select with a "Mudar" button, in a form that posts to `/locale`** (this decision's first version): it worked without scripts, but took two controls and a label, and the owner chose a menu of links.
- **An ARIA `menu`:** it promises arrow keys and roving focus that a list of links does not need, and it needs scripts.
- **A `popover` opened by `popovertarget`:** it works without scripts and closes itself on Escape and outside, but placing it next to its button needs CSS anchor positioning, which not every supported browser has.
- **A custom client strategy, or keeping Paraglide's resolution and stopping only its `setLocale`:** the page's `<html lang>` already holds the server's answer, so reading it is the whole client side.
- **A small map of names keyed by locale:** `Intl.DisplayNames` gives each name in its own language from the locale alone, so there is nothing to keep in sync.

## Related

- [i18n](../features/i18n.md)
- [Public site](../features/public-site.md)
- [Design system](../features/design-system.md)
- [Decision 0015: Paraglide for i18n](0015-paraglide-i18n.md)
- [Decision 0059: ui-sdk components with our own theme](0059-ui-sdk-components-with-our-own-theme.md)
- [Decision 0072: one header on every page](0072-one-header-on-every-page.md)
