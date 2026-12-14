<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="src/lib/assets/brand/passagem-readme-dark.svg">
  <img src="src/lib/assets/brand/passagem-readme.svg" alt="The Caderno mark: a handwritten line that turns into steps" width="160">
</picture>

# Caderno

**A notebook you share with your AI assistant.**

[Website](https://caderno.io) · [Connect your assistant](https://caderno.io/ajuda/conector) · [Self-hosting](wiki/features/self-hosting.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)
[![CI](https://github.com/Boathouse-Group/caderno/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Boathouse-Group/caderno/actions/workflows/ci.yml)
[![Container image on ghcr.io](https://img.shields.io/badge/container-ghcr.io-blue)](https://github.com/Boathouse-Group/caderno/pkgs/container/caderno)
[![DCO: sign-off required](https://img.shields.io/badge/DCO-sign--off%20required-blue)](CONTRIBUTING.md#sign-your-commits-developer-certificate-of-origin)

</div>

Notes are plain markdown, with folders, tags and wikilinks. The assistant (Claude, ChatGPT, Cursor or any MCP client) reads and writes your notes through a remote MCP connector. You read and edit the same notes in a web app.

The idea is "you and your assistant, in the same notebook", for long sessions and complex ideas. Your assistant stays yours: the app never runs an LLM.

## Status

The current release is 1.10.0.

## License

[AGPL-3.0](LICENSE). Fully open source, with self-hosting as a first-class way to run it. Boathouse Group is the company behind the product.

## Documentation

- [wiki/index.md](wiki/index.md) is the catalogue of product, features, architecture and decisions. The wiki is the source of truth.
- [AGENTS.md](AGENTS.md) explains how the wiki is organised and maintained, for people and for code agents.

## Contributing

- [CONTRIBUTING.md](CONTRIBUTING.md): how to set up the project, the quality gates, the wiki rule and the sign-off of every commit (Developer Certificate of Origin).
- [SECURITY.md](SECURITY.md): how to report a vulnerability privately.
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md): the Contributor Covenant, version 2.1.

## Development

Prerequisites: Node 22.18+, pnpm 12, PostgreSQL 16+, and an SMTP server for sign-in emails (a local [MailPit](https://mailpit.axllent.org/) is enough).

```sh
pnpm install
cp .env.example .env          # then fill DATABASE_URL, BETTER_AUTH_SECRET and SMTP_*
createuser --createdb --pwprompt caderno    # .env.example and .env.test use the password caderno_dev
createdb -O caderno caderno_dev && createdb -O caderno caderno_test
pnpm dev                      # http://localhost:5190, migrations run on start
```

Quality gates. Before a push, run `pnpm lint`, `pnpm check` and the tests of the areas you changed. The full set below runs in CI on every pull request, and a change reaches `main` only when it is green:

```sh
pnpm lint                     # prettier + eslint
pnpm check                    # svelte-check / TypeScript
pnpm test:unit --run          # Vitest against the caderno_test database, plus the wiki lint
pnpm test:storybook           # every Storybook story as a browser test, with axe
pnpm test:e2e                 # Playwright end-to-end tests: start their own apps on their own database, with MailPit
```

`pnpm storybook` shows every component in its states at http://127.0.0.1:6190.

See [wiki/operations/development.md](wiki/operations/development.md) for what is already decided.

## Self-hosting

With Docker and Docker Compose, the install pulls the published image of one release:

```sh
git clone https://github.com/Boathouse-Group/caderno.git && cd caderno
docker compose up -d
docker compose logs app | grep "SETUP REQUIRED"   # the setup code
```

Then open http://localhost:3000/setup on that machine and enter the code. To upgrade, back up first, set `CADERNO_VERSION` in `.env` to the new release, then run `docker compose pull` and `docker compose up -d`. When the pinned release image is not published yet, or to run your own changes, build it from your copy of the source with the override in [compose.build.yaml](compose.build.yaml): `docker compose -f compose.yaml -f compose.build.yaml up -d --build` (Docker Compose 2.24 or later). HTTPS, backups and every setting: [wiki/features/self-hosting.md](wiki/features/self-hosting.md). Kubernetes: [wiki/operations/kubernetes.md](wiki/operations/kubernetes.md).
