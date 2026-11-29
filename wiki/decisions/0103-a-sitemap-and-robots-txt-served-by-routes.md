---
date: 2026-11-29
origin: engineering, robots.txt rules by the owner (issue #13, 2026-11-29)
status: accepted
---

# 0103 A sitemap, and robots.txt served by a route

Supersedes in part [decision 0086](0086-real-icon-urls-and-brand-icons-from-configuration.md), whose "`static/` keeps only `robots.txt` and the email logo" becomes "`static/` keeps only the email logo". Its icon routes stand as decided there.

## Context

Search engines found the public site only by following links: the app had no sitemap, and `static/robots.txt` allowed everything without naming one ([decision 0083](0083-privacy-policy-and-terms-only-on-the-hosted-service.md)). A `Sitemap:` line needs an absolute address, and the address of an install comes from `ORIGIN`, which a static file cannot know. Static files are served before any route, so the file had to go for a route to answer.

## Decision

- **`/sitemap.xml`** is a route (`src/routes/sitemap.xml/+server.ts`) that lists the public site at absolute addresses on `ORIGIN`, built by `sitemapPaths` in `src/lib/server/site/sitemap.ts` from `PUBLIC_ROUTES`: every public route, the guides (`/ligar/<client>`, every client of `GUIDE_CLIENTS`) and the templates (`/modelos/<name>`) expanded, never `/convite/<code>` (one person's invitation) and never a signed-in page. The privacy policy and the terms are listed only where they answer, on the hosted service ([decision 0083](0083-privacy-policy-and-terms-only-on-the-hosted-service.md)).
- **One address per page.** A page answers in the reader's language at the same address ([decision 0074](0074-default-language-and-the-switch-in-the-footer.md)), so the sitemap lists it once, with no alternate-language entries and no dates.
- **`/robots.txt`** is a route too (`src/routes/robots.txt/+server.ts`, `robotsTxt` in the same module) with the rules of the old file, which allow everything to every crawler (`User-agent: *`, an empty `Disallow:`), and one more line, `Sitemap: <ORIGIN>/sitemap.xml`. `static/robots.txt` is gone.
- Both answer with `Cache-Control: public, max-age=3600`.
- A test compares the sitemap with `PUBLIC_ROUTES` and fails on a new public route with a parameter that it cannot expand, so a new public page joins the sitemap or is left out on purpose.

## Consequences

- A self-hosted install gets a sitemap and a robots file on its own address with no setting.
- A public route with a parameter needs its pages listed in `sitemap.ts` before the tests pass.
- The routes go through the request hooks, which the static file skipped; the cache lifetime keeps this small.

## Alternatives considered

- **Keep `static/robots.txt` and add a static sitemap.** Neither can hold the install's own address. Rejected.
- **Keep the app's own paths out of the crawl in `robots.txt`.** The owner kept the old rules, which allow everything; the sitemap only adds the public pages to what crawlers find.
- **A sitemap with a language alternate per page.** There is one address per page, so there is nothing to point at. Rejected.
