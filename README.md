# Caderno

Caderno is a markdown notebook that you share with your AI assistant. The assistant (Claude, ChatGPT, Cursor or any MCP client) reads and writes your notes through a remote MCP connector. You read and edit the same notes in a web app.

The idea is "you and your assistant, in the same notebook", for long sessions and complex ideas. Your assistant stays yours: the app never runs an LLM.

## Status

Early development. Nothing is released yet.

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
createdb cais_dev && createdb cais_test
pnpm dev                      # http://localhost:5190, migrations run on start
```

Quality gates, all required before every push:

```sh
pnpm lint                     # prettier + eslint
pnpm check                    # svelte-check / TypeScript
pnpm test:unit --run          # Vitest against the cais_test database, plus the wiki lint
pnpm test:e2e                 # Playwright end-to-end test against the dev server and MailPit
```

Self-hosting with Docker: see [compose.yaml](compose.yaml).

See [wiki/operations/development.md](wiki/operations/development.md) for what is already decided.
