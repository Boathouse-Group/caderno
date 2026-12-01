# AGENTS.md

This file is the schema of the repository's LLM Wiki. It tells every agent and every maintainer how knowledge is stored here, how to change it and what must stay true. Read it before touching anything.

The LLM Wiki pattern, described by Andrej Karpathy in [his llm-wiki gist](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f), is an LLM-maintained, interlinked markdown wiki that sits between immutable raw sources and the agent that works on the code. Nobody re-derives the product from scratch in each session: the wiki already holds the synthesis, and each session leaves it a little better.

## The three layers

1. **`raw/` holds immutable sources.** Briefs, handoffs, meeting notes and exports go here exactly as received (apart from redactions the file itself documents). Never edit a raw file after it is committed. New information arrives as a new raw file.
2. **`wiki/` holds the maintained knowledge.** It is the source of truth for product and engineering: what the app does, how it is built and why. Agents own this layer and keep it current.
3. **`AGENTS.md` (this file) is the schema.** It defines the page types, the required front matter, the operations and the hard rules.

Everything in the repository (wiki, docs, code, comments, commit messages) is written in English.

## Layout of `wiki/`

- `index.md` is the catalogue. It lists every page with a one-line summary, grouped as Product, Features, Architecture, Decisions and Operations.
- `log.md` is the chronological record of changes to the wiki.
- `product/` holds the vision and the glossary.
- `features/` has one page per feature.
- `architecture/` describes the system as it is designed today. Details that are not built yet are marked "planned".
- `decisions/` has one page per decision, numbered `NNNN-short-slug.md`.
- `operations/` covers local development, testing and running the app.

## Page types and required front matter

Every page starts with a single H1 title. Feature and decision pages also start with YAML front matter. Values stay on one line and contain no colons.

**Feature pages** (`wiki/features/*.md`) require:

```yaml
---
status: planned
phase: v1
updated: 2026-11-26
---
```

- `status` is `planned`, `in-progress` or `done`.
- `phase` is `v1`, `phase-2` or `phase-3`.
- `updated` is the date of the last change to the page, as `YYYY-MM-DD`.

Sections, in this order: **Summary**, **Behaviour** (the decided rules, stated precisely), **Open questions**, **Related**. Write "None." under an empty section.

**Decision pages** (`wiki/decisions/*.md`) require:

```yaml
---
date: 2026-11-26
origin: engineering (2026-11-26)
status: accepted
---
```

- `date` is when the decision was taken.
- `origin` says where it came from, for example `product (planning session 2026-11-25)` or `engineering (2026-11-26)`.
- `status` is `accepted` or `superseded`.

Sections, in this order: **Context**, **Decision**, **Consequences**, **Alternatives considered**. A decision is never rewritten when it changes. Write a new decision, mark the old one `superseded` and link the two.

**Architecture, product and operations pages** have no required front matter. Keep them short and link to the features and decisions they depend on.

## Operations

### Ingest a new raw source

1. Save the source under `raw/` with a dated name (`YYYY-MM-DD-topic.md`). Redact anything that must not be public and say so at the top of the file.
2. Read it in full.
3. Update every wiki page it affects: feature pages, architecture, glossary, operations. Add a decision page for each decision it closes.
4. Add the new pages to `wiki/index.md`.
5. Append an entry to `wiki/log.md` that names the source and lists the pages touched.
6. Run the wiki lint.

### Answer a question

1. Start from `wiki/index.md`, then open the pages it points to.
2. Answer from the wiki. Read the code only for details the wiki does not hold.
3. When the answer revealed a gap or an error in the wiki, fix the page in the same session and log it.

### Lint

Run `node scripts/wiki-lint.ts`. It reports broken relative links, orphan pages, pages missing from `wiki/index.md`, feature pages without `status`, `phase` and `updated`, decision pages without `date`, `origin` and `status`, and a malformed or out-of-order log. It exits with code 1 on any problem. The same check runs inside the test suite (`scripts/wiki-lint.spec.ts`) and therefore in CI.

Periodically read the wiki the way a new maintainer would: look for contradictions between pages, features marked `planned` that already exist in code, and decisions the code has outgrown.

## Hard rules

- A change that alters a feature updates that feature's page in the same commit, together with `updated`, and `status` when it moves.
- A change that alters the design updates `wiki/architecture/overview.md` in the same commit.
- Every decision page has a date and an origin.
- Every page is listed in `wiki/index.md` and linked from at least one other page.
- `wiki/log.md` is append-only, with the newest entry at the bottom. One entry per session or change, under a heading of the form `## [YYYY-MM-DD] kind | title`. Typical kinds are `ingest`, `setup`, `feature`, `decision`, `fix` and `lint`.
- Links between wiki pages are relative markdown links, `[text](path.md)`. They work on GitHub. Wikilinks belong to the product's own notes, and this wiki uses relative links only.
- English only.
- The repository is public. It holds nothing commercial: no prices, no plan sizes or numbers, no revenue strategy. It holds no names of people other than the maintainers (Afonso Figuinha, owner, and Rui Pedro Borges, co-maintainer). The company behind the product, Boathouse Group, may be named.
- The product name is Caderno ([decision 0054](wiki/decisions/0054-product-name-caderno.md)). It may appear in the wiki, the README and examples. In code, anything the user sees takes the brand from configuration (`PUBLIC_APP_NAME`, see [decision 0011](wiki/decisions/0011-brand-from-configuration.md)), so a self-hosted instance can change it. The repository is `Boathouse-Group/caderno` ([decision 0075](wiki/decisions/0075-the-repository-moves-to-boathouse-group-caderno.md)).
- The wiki lint must pass before every push.

## Working in this repo

For code agents.

1. Read [wiki/index.md](wiki/index.md) first. Then read the feature and architecture pages that cover the area you will change, and the decisions they link to.
2. Change code and wiki together. When a rule in the code and a rule in the wiki disagree, stop and find out which one is right before editing either.
3. Quality gates ([decision 0134](wiki/decisions/0134-the-full-suite-runs-in-ci-before-main.md)). Before every push, locally, all at zero: `pnpm lint`, `pnpm check`, the wiki lint and the tests of the areas that changed (the server tests, and the client or Storybook tests only of the components that changed). The full suite, end-to-end included, runs in CI on a pull request from a branch. The fast-forward of `main` to the branch, the release tag and the deploy come only after that CI is green.
4. Dev emails go to the dedicated MailPit and never leave it. See [operations/development.md](wiki/operations/development.md).
5. Commit messages and PR descriptions follow the same rules as the wiki: English, nothing commercial, no personal names beyond the maintainers.
6. Improvements we want to make are GitHub issues in the repository, with the same rules. The wiki links to the issue when it names work not done yet ([decision 0102](wiki/decisions/0102-improvements-are-tracked-as-github-issues.md)). Vulnerabilities follow `SECURITY.md` and never go in a public issue. Every issue gets a milestone when it is opened: a concrete batch, chosen by theme and order. The milestone "Later" is only for issues where it is still unsure whether we do them at all.
7. CI tests a commit once ([decision 0136](wiki/decisions/0136-ci-tests-a-commit-once-and-builds-the-image-beside-the-tests.md)). A push to `main` or a release tag of a commit that already has a green CI run, such as the head of its pull request, only builds and publishes the image. So `main` moves by fast-forward to the exact commit whose CI is green; a merge commit, a squash or an amended commit runs every check again on `main`.
