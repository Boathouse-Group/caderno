# Contributing

Thank you for helping with Caderno. This file says how to set up the project, what every change must pass and how contributions are signed.

Please read the [code of conduct](CODE_OF_CONDUCT.md) first. To report a vulnerability, follow the [security policy](SECURITY.md) and do not open a public issue.

## Set up

Prerequisites: Node 22.18 or later, pnpm 12, PostgreSQL 16 or later, and a local [MailPit](https://mailpit.axllent.org/) for the sign-in emails.

```sh
pnpm install
cp .env.example .env          # then fill DATABASE_URL, BETTER_AUTH_SECRET and SMTP_*
createuser --createdb --pwprompt caderno    # .env.example and .env.test use the password caderno_dev
createdb -O caderno caderno_dev && createdb -O caderno caderno_test
pnpm dev                      # http://localhost:5190, migrations run on start
```

[wiki/operations/development.md](wiki/operations/development.md) has the details: the configuration, email in development, the development tools and the demo account.

## The wiki comes with the code

The wiki in [`wiki/`](wiki/index.md) is the source of truth for what the product does and why. [AGENTS.md](AGENTS.md) is its schema, and it applies to people and code agents alike. In short:

- Read [wiki/index.md](wiki/index.md) and the pages of the area you change before you change code.
- A change that alters a feature updates that feature's page in the same commit, with its `updated` date, and its `status` when it moves.
- A change that alters the design updates [wiki/architecture/overview.md](wiki/architecture/overview.md) in the same commit.
- A decision is never rewritten. Write a new decision page, mark the old one superseded and link the two.
- Append an entry to [wiki/log.md](wiki/log.md) for each change.
- Everything in the repository is in English, and it holds nothing commercial: no prices, plan sizes or revenue numbers.

## Quality gates

Every pull request must pass these, all at zero:

```sh
pnpm wiki:lint                # links, index, front matter and the log
pnpm lint                     # prettier and eslint
pnpm check                    # svelte-check and TypeScript
pnpm test:unit --run          # Vitest against the caderno_test database, the wiki lint included
pnpm test:storybook           # every Storybook story as a browser test, with axe
pnpm test:e2e                 # Playwright on its own apps and database, with MailPit
```

A new component in `src/lib/components/` comes with its Storybook stories ([wiki/operations/development.md](wiki/operations/development.md#storybook)).

CI runs the same checks on every pull request, with a production build for the end-to-end tests. [wiki/operations/testing.md](wiki/operations/testing.md) explains each layer of tests.

## Sign your commits (Developer Certificate of Origin)

Contributions are accepted under the [Developer Certificate of Origin](https://developercertificate.org/) (DCO), version 1.1. There is no contributor license agreement. Your contribution is licensed under the repository's license, [AGPL-3.0](LICENSE).

By signing off a commit you certify the DCO for it. Add the sign-off with `git commit -s`, which appends a line with the name and email of your Git configuration:

```text
Signed-off-by: Your Name <you@example.com>
```

Every commit of a pull request needs this line, with the email of the commit's author, and a CI check refuses the pull request otherwise. To sign off commits you already made, run `git rebase --signoff main` and push again.

The text you certify:

```text
Developer Certificate of Origin
Version 1.1

Copyright (C) 2004, 2006 The Linux Foundation and its contributors.

Everyone is permitted to copy and distribute verbatim copies of this
license document, but changing it is not allowed.


Developer's Certificate of Origin 1.1

By making a contribution to this project, I certify that:

(a) The contribution was created in whole or in part by me and I
    have the right to submit it under the open source license
    indicated in the file; or

(b) The contribution is based upon previous work that, to the best
    of my knowledge, is covered under an appropriate open source
    license and I have the right under that license to submit that
    work with modifications, whether created in whole or in part
    by me, under the same open source license (unless I am
    permitted to submit under a different license), as indicated
    in the file; or

(c) The contribution was provided directly to me by some other
    person who certified (a), (b) or (c) and I have not modified
    it.

(d) I understand and agree that this project and the contribution
    are public and that a record of the contribution (including all
    personal information I submit with it, including my sign-off) is
    maintained indefinitely and may be redistributed consistent with
    this project or the open source license(s) involved.
```

## Pull requests

- Keep a pull request to one change, with its tests and its wiki pages.
- Write commit messages in English, in the conventional style of the history (`feat(scope): ...`, `fix(scope): ...`, `docs(wiki): ...`).
- Describe what changes for people using the product, and how you tested it.
