import type { RequestHandler } from './$types';
import { PUBLIC_POSTHOG_HOST, PUBLIC_POSTHOG_KEY } from '$app/env/public';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import { ANALYTICS_PATH } from '#lib/posthog/options.ts';
import { forwardToPostHog, proxyTarget } from '#lib/server/posthog-proxy.ts';

/** The SDK's paths end with a slash (`/e/`), as PostHog's do; no redirect without it. */
export const trailingSlash = 'ignore';

/** The browser's PostHog requests (posthog-proxy.ts); without a key the address does not exist. */
const target = PUBLIC_POSTHOG_KEY ? proxyTarget(PUBLIC_POSTHOG_HOST) : null;

const notFound = () => new Response('Not Found', { status: 404 });

const forward: RequestHandler = async ({ request, locals, url }) => {
	if (!target) return notFound();
	try {
		await enforce([['analytics_ip', locals.clientIp]]);
	} catch (err) {
		if (!(err instanceof RateLimitError)) throw err;
		return new Response(null, { status: 429, headers: { 'retry-after': String(err.retryAfter) } });
	}
	const path = url.pathname.slice(ANALYTICS_PATH.length);
	return forwardToPostHog(request, target, path, url.search);
};

export const GET = forward;
export const POST = forward;
export const fallback: RequestHandler = notFound;
