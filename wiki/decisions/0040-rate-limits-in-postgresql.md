---
date: 2026-11-26
origin: engineering (end-to-end security review 2026-11-26)
status: accepted
---

# 0040 Request limits are counted in PostgreSQL, per client address and per subject

## Context

Better Auth limits only requests that pass through its router, so our own server-side calls (`auth.api` for sign-in links, the review password, the provider sign-in) were never limited. Its default store lives in each process, and it took the client address from X-Forwarded-For with no trusted proxies. Nothing limited shares, team invitations, the companies form, exports, imports or MCP requests.

## Decision

- **One limiter for the app** (`src/lib/server/rate-limit/limiter.ts`): a fixed window per key in the table `rate_limit` (migration `0012`), counted by one `insert … on conflict do update` so every instance shares the counters and two requests at the same moment never both take the last place. A rule may add a lockout: past the limit, the key stays refused until that long after the last refused request. Expired rows are deleted now and then.
- **Limits are configuration** (`src/lib/server/rate-limit/rules.ts`, overridden by `RATE_LIMITS` as JSON, `off` for none; an unknown name stops the start). Defaults: sign-in links 100 per 15 minutes per client address and 5 per 15 minutes per recipient; review password attempts 20 per 15 minutes per address and 5 per 15 minutes per account, then locked 15 minutes; shares 30 an hour per owner and 3 an hour per owner and address; team invitations 30 an hour per admin and 1 per 10 minutes per admin and address; the companies form 5 an hour per address; exports and imports 10 an hour per person; MCP requests 600 a minute per connection or token.
- **One limit stays on with `RATE_LIMITS=off`:** `signin_code_email`, the tries at a sign-in code per address, with its default values ([decision 0085](0085-sign-in-by-a-code-in-the-email.md)). A 6-digit code has a million values, and the 3 tries each code allows are not a bound once a new code can be asked for; without this limit the code could be guessed in hours. `enforce` keeps the names in `ALWAYS_ON_LIMITS` (`rules.ts`) when limits are off.
- **Better Auth's own limiter uses the same table** (`customStorage`) and the same client address, and is on unless `RATE_LIMITS=off`. Its rules for the OAuth token, registration, introspection and revocation endpoints are raised (600, 60, 600 and 120 a minute per address) because assistant platforms call them from a few shared addresses for all their users; opening sign-in links is 120 a minute per address (Better Auth's 5 would stop an office behind one address); the discovery documents have no limit.
- **The client address** (`src/lib/server/rate-limit/client-ip.ts`) is the connection's own address, unless that address is one of `TRUSTED_PROXIES` (addresses or CIDR ranges): then X-Forwarded-For is read from the right, trusted hops skipped, and the first other address is the client. Unset, no proxy is trusted. The request hook puts it in `locals.clientIp` and in the header `x-notebook-client-ip`, replacing anything the client sent, and Better Auth reads only that header.
- **A refused request gets a plain message**, "Too many requests. Try again in a few minutes." / "Demasiados pedidos. Tenta outra vez dentro de alguns minutos.", on the form that was sent; an export comes back to its page with the message; MCP answers 429 with a JSON-RPC error and `Retry-After`.

## Consequences

- Behind a proxy that is not in `TRUSTED_PROXIES`, every person shares the proxy's address and its limits. The compose file trusts Docker's private ranges (the app's port is published on loopback only), and the Helm chart and the self-hosting page say what to set.
- Every limited request costs one write to PostgreSQL.
- The end-to-end tests start with no counted requests (`tests/e2e/helpers/global-setup.ts`), since every test reaches the app from the same address; they exhaust only per-subject limits (an address, an account), never per-address ones.

## Alternatives considered

- **Better Auth's limiter alone.** It does not see our server-side calls, and the routes it does see are not the ones that send mail.
- **An in-memory or Redis store.** Memory is per process; Redis would be a second store against [decision 0012](0012-postgresql-only-store.md).
- **Trusting the left-most X-Forwarded-For.** Any client writes it, so anyone would get a fresh limit with every request.
