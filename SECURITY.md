# Security policy

## Reporting a vulnerability

Report vulnerabilities privately, through GitHub's private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**, or go straight to [the form](https://github.com/Boathouse-Group/caderno/security/advisories/new). Only the maintainers see the report.

Never report a vulnerability in a public issue, a pull request, a discussion or any other public place.

Please include what you found, the steps or a proof of concept that shows it, the version or commit you tested, and what an attacker could do with it. We answer in the report, keep you informed while we fix it, and credit you in the advisory if you wish.

## Scope

In scope:

- The code in this repository, at the latest commit of `main`.
- The service we host at [caderno.io](https://caderno.io).

Out of scope:

- Installations that other people run on their own servers. Report problems of the code itself to us; the operator of an installation is responsible for its configuration and updates.
- The AI assistants and other MCP clients people connect, and the providers behind them.
- Denial of service by volume, spam, and findings that need a compromised device or account.

## Testing against caderno.io

Test only with accounts you own, and never read, change or delete other people's data. Do not run automated scanners or load tests against the hosted service. If you reach data that is not yours, stop and tell us in the report.
