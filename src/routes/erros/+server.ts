import type { RequestHandler } from './$types';
import { PUBLIC_SENTRY_DSN } from '$app/env/public';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import { forwardEnvelope, tunnelTarget } from '#lib/server/sentry-tunnel.ts';

/** The browser's Sentry reports (sentry-tunnel.ts); without a DSN the address does not exist. */
const target = tunnelTarget(PUBLIC_SENTRY_DSN);

const notFound = () => new Response('Not Found', { status: 404 });

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!target) return notFound();
	try {
		await enforce([['error_report_ip', locals.clientIp]]);
	} catch (err) {
		if (!(err instanceof RateLimitError)) throw err;
		return new Response(null, { status: 429, headers: { 'retry-after': String(err.retryAfter) } });
	}
	return forwardEnvelope(request, target);
};

export const fallback: RequestHandler = notFound;
