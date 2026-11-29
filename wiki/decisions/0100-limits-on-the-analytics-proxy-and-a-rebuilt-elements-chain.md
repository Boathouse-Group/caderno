---
date: 2026-11-29
origin: engineering (review of the Admin tab, connection edit and PostHog batch, 2026-11-29)
status: accepted
---

# 0100 Limits on the analytics proxy, and a rebuilt elements chain

## Context

[Decision 0097](0097-product-analytics-and-session-replay-in-posthog.md) has the browser send its PostHog requests to `/eventos`, which forwards them, with bodies of at most 4 MB. An endpoint open to every visitor that reads 4 MB bodies and forwards without a cap on requests in flight lets a few clients hold memory and sockets. Autocapture also sends `$elements_chain`, a string of the clicked elements with their classes, ids, texts and attribute values. The SDK sends `$elements` as well only when the project's configuration lacks `elementsChainAsString`, so the string is the one carrier the app must reduce.

## Decision

- **The body cap is 1 MiB** (`MAX_BODY_BYTES` in `src/lib/server/posthog-proxy.ts`). posthog-js 1.455 flushes a recording buffer at 0.9 MB before compression (`RECORDING_MAX_EVENT_SIZE`) and gzips every request, so a normal request is well under 1 MiB. A single recording event larger than that (up to 5 MB before the SDK strips data URIs) travels alone and is gzipped; a body still over 1 MiB gets 413 and the SDK drops that chunk.
- **At most 20 requests are forwarded at once** (`MAX_IN_FLIGHT`, a counter in the process). Above it the proxy answers 503 with `retry-after: 5`; a request that fails, times out or is refused counts out again.
- **A 204, 205 or 304 answer from PostHog is passed on without a body**, as a `Response` requires.
- **The body has 10 seconds to arrive** (`BODY_TIMEOUT_MS`). The in-flight place is taken before the body is read, so a body that never ends would hold it; on the deadline the stream is cancelled and the proxy answers 408 (400 when the stream breaks), and the place is released in every case.
- **`$elements_chain` is rebuilt from the raw string** (`scrubProperties` in `src/lib/posthog/options.ts`). Elements are split on `;` outside quotes, following the SDK's grammar (`tag.class:key="value"key="value"`, a quote in a value escaped as `\"`). Only the tag name (checked as a tag name) and the digits of `nth-child` and `nth-of-type` are kept, and the chain is written in the same format (`tag:nth-child="2"nth-of-type="1"`), so no class, id, text, link or attribute value can pass. An element that does not parse is dropped, and a chain left empty is dropped.

## Consequences

- The 4 MB in decision 0097's sixth point is now 1 MiB; the rest of that decision stands.
- The count is per process, so with several replicas the cap is per replica.
- Proved by `src/lib/server/posthog-proxy.spec.ts`, `src/lib/posthog/options.spec.ts` and `tests/e2e/analytics-on.e2e.ts`, which also writes a known string to the console during the recording and checks it never reaches PostHog.

## Alternatives considered

- **A rate limit by client only** (the existing `analytics_ip`). It does not bound the memory held at one moment across clients.
- **Dropping `$elements_chain`.** PostHog's actions read it, so the rebuilt form keeps the tags and positions it can still use.
