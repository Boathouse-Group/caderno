---
date: 2026-11-29
origin: product owner (issue #6, 2026-11-29), details by engineering
status: accepted
---

# 0108 Storybook for the components

## Context

The owner asked for a Storybook with every component in one place, to view them and to test them ([#6](https://github.com/Boathouse-Group/caderno/issues/6)). The app runs on SvelteKit 3, Svelte 5 and Vite 8, and its components read `$app/env/public`, `$app/paths`, `$app/state`, `$app/forms` and `$app/navigation`. The page `/design` already shows the palette, the type and every ui-sdk part in its variants ([design system](../features/design-system.md)).

Storybook's stable line on 2026-11-29 is 10.6.9. Its SvelteKit framework is built for SvelteKit 2: SvelteKit 3 support, which drops SvelteKit 2, lands in Storybook 11 (storybookjs/storybook#36610), the 10.x test sandbox is pinned to SvelteKit 2, and a static build of 10.x fails on a component that imports `$app/paths` under SvelteKit 3 (storybookjs/storybook#37098). Storybook 11.0.0-rc.1 (2026-11-26) declares `@sveltejs/kit ^3` and `vite ^8`, defines the constants SvelteKit's compile plugin would, and builds Svelte CSF into the framework.

## Decision

- **Version.** Storybook 11.0.0-rc.1: `storybook`, `@storybook/sveltekit`, `@storybook/addon-a11y` and `@storybook/addon-vitest`, development dependencies pinned exactly, with `@vitest/browser` at the version of Vitest. It moves to 11.0.0 once that ships. No docs addon: it brings React and MDX, and the canvas with its controls is enough.
- **Stories.** One `*.stories.svelte` file beside each component of `src/lib/components/`, in Svelte CSF with CSF 4 factories (`preview.meta()` from `#storybook/preview.ts`, a subpath import in `package.json`). The sidebar follows the folders (`ui/Badge`, `notes/NoteTree`). Each file covers the states that matter: default, disabled, error, waiting, long text, empty, and an English story (`globals: { locale: 'en' }`) where the component has text. Texts come from the Paraglide messages, read at render time, so the toolbar's language changes them; no story adds a message.
- **The app's look.** `.storybook/main.ts` builds on the app's `vite.config.ts` (Tailwind, Paraglide, the SvelteKit plugin, which Storybook trims), and `.storybook/preview.ts` loads `src/routes/layout.css` and the two fonts. The language is `<html lang>`, as in `hooks.client.ts`, set from the toolbar (Português by default, as the end-to-end audits use). The app has no dark mode, so neither does Storybook.
- **SvelteKit modules.** Storybook's mocks of `$app/forms`, `$app/navigation` and `$app/state`: a story sets `page` in `beforeEach` and a form's result with `formAction` from `@storybook/sveltekit/forms.mock`. `$app/env/public` is an alias to `.storybook/env-public.ts`, with the brand and the source link that `src/env.ts` defaults to and no Sentry or PostHog key, the same in dev, the static build and the tests. No component changed for Storybook.
- **Tests.** `pnpm test:storybook` (`vitest.storybook.config.ts`, the app's Vite config without its test projects) runs every story as a test in headless Chromium through `@storybook/addon-vitest`: the story renders, its `play` function passes, and axe finds no violation of WCAG 2.1 A or AA, the tags of `tests/e2e/helpers/axe.ts` (`a11y.test: 'error'`). It is not part of `pnpm test`; CI runs it in its own `storybook` job, beside `checks`.
- **Scripts.** `pnpm storybook` serves it on `127.0.0.1:6190`, a port clear of Storybook's usual 6006, which other tools on a developer's machine use, and of the dev server (5190), the second test app (5191) and the preview (4190); `pnpm storybook:dev-server` serves it on every interface for the shared development environment ([development](../operations/development.md#storybook)); `--exact-port` stops it rather than taking another port. `pnpm build-storybook` writes the static build to `storybook-static/`, ignored by git.
- **Not in the app.** No route imports a story or `.storybook/`, so the app's build has none of it, and `scripts/check-build.ts` needs no change. `.dockerignore` keeps `.storybook/`, `storybook-static/`, `vitest.storybook.config.ts` and the stories out of the image's build context, and `pnpm prune --prod` drops the packages.
- **`/design` stays.** It is the reference page for the visual identity: the table of parts and their sources, the palette, the type and the ui-sdk parts in their variants, served by the app and audited by `tests/e2e/design.e2e.ts`. Storybook shows our own components one by one, in their states, and tests them. The ui-sdk parts have no stories; the wiki links the two.

## Consequences

- A new component in `src/lib/components/` comes with its stories ([development](../operations/development.md#storybook)).
- `CreateForm` renders inside an open dialog in its stories, since its Cancel is the dialog's Close part. `ContactForm` is `novalidate`, so its stories answer a post with the server's result through `formAction` instead of relying on the browser's checks.
- The `$app/env/public` alias comes from a small plugin in `.storybook/main.ts`, placed after SvelteKit's, whose own `$app` alias would otherwise win; the `Medium` story of `ui/Logo` checks that the brand comes from that file.
- The editor's CodeMirror modules and Mermaid are in Storybook's `optimizeDeps.include`, so a cold test run never reloads the page halfway; a new dependency that loads late needs the same.
- Storybook's dev server, its tests and the other browser tests never run together, nor with `vite dev` for the tests ([testing](../operations/testing.md)).
- A release candidate can change before 11.0.0; the upgrade is a version bump and a run of `pnpm test:storybook` and `pnpm build-storybook`.

## Alternatives considered

- **Storybook 10.6.9, the stable line.** It does not support SvelteKit 3; it would need our own defines for SvelteKit's build constants and a mock for `$app/env/public`, all of it dropped again by the move to 11.
- **More states on `/design`.** No isolation, no test per state, and every state would ship in the app.
- **Svelte CSF with `defineMeta` (CSF 3).** Storybook 11 still reads it but marks CSF 1 to 3 for removal.
- **A `storybook` project in `vite.config.ts`.** `pnpm test:unit` would run it, and so would `pnpm test`.
- **Stories in a folder of their own.** They would drift from the components they show.
