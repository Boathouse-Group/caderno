/**
 * The browser's PostHog requests come to `/eventos` on this origin and the server forwards them
 * (decision 0097), so the page connects only to itself (`connect-src 'self'`), ad blockers leave
 * them alone and PostHog never sees the person's IP address. Only the SDK's ingestion,
 * recording, flags and configuration paths go on, to the configured host, with the body, the
 * query and the content type, and nothing else of the request.
 */
import { readBody } from './read-body.ts';

/** The largest request taken: a batch of events or a chunk of a recording, compressed. */
export const MAX_BODY_BYTES = 4 * 1024 * 1024;

/** How long PostHog has to answer. */
export const UPSTREAM_TIMEOUT_MS = 10_000;

/** The paths the browser SDK uses: events, recordings, flags, and the project's configuration. */
const INGESTION = /^\/(?:e|s|batch|flags|i\/v0\/e)\/?$/;
const CONFIG = /^\/array\/[A-Za-z0-9_-]{1,200}\/config$/;

export interface ProxyTarget {
	/** Where events, recordings and flags go. */
	api: string;
	/** Where the project's configuration is read. */
	assets: string;
}

/**
 * The hosts behind `/eventos` for a PostHog host: PostHog's clouds serve the configuration from
 * their assets host (`eu-assets.i.posthog.com`), any other instance from itself.
 */
export function proxyTarget(host: string): ProxyTarget {
	const url = new URL(host);
	const cloud = /^(eu|us)\.i\.posthog\.com$/.exec(url.hostname);
	return {
		api: url.origin,
		assets: cloud ? `${url.protocol}//${cloud[1]}-assets.i.posthog.com` : url.origin
	};
}

/** The upstream URL for a path under `/eventos`, or null for a path the SDK does not use. */
export function upstreamUrl(target: ProxyTarget, path: string, search: string): string | null {
	if (CONFIG.test(path)) return `${target.assets}${path}${search}`;
	if (INGESTION.test(path)) return `${target.api}${path}${search}`;
	return null;
}

/** The upstream headers passed back: what the SDK reads of an answer. */
const PASSED_BACK = ['content-type', 'retry-after'];

/**
 * Forwards one request of the browser SDK: 404 for a path it does not use, 413 when the body is
 * too large, PostHog's own answer otherwise (502 when it cannot be reached or does not answer
 * within `UPSTREAM_TIMEOUT_MS`). No cookie, address or browser header goes on.
 */
export async function forwardToPostHog(
	request: Request,
	target: ProxyTarget,
	path: string,
	search: string,
	send: typeof fetch = fetch
): Promise<Response> {
	const url = upstreamUrl(target, path, search);
	if (!url) return new Response(null, { status: 404 });
	const reading = request.method === 'GET' || request.method === 'HEAD';
	const body = reading ? undefined : await readBody(request, MAX_BODY_BYTES);
	if (body === null) return new Response(null, { status: 413 });
	const headers = new Headers();
	const type = request.headers.get('content-type');
	if (type) headers.set('content-type', type);
	let upstream: Response;
	try {
		upstream = await send(url, {
			method: reading ? 'GET' : 'POST',
			headers,
			body: body as Uint8Array<ArrayBuffer> | undefined,
			redirect: 'error',
			signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
		});
	} catch {
		return new Response(null, { status: 502 });
	}
	let answer: ArrayBuffer;
	try {
		answer = await upstream.arrayBuffer();
	} catch {
		return new Response(null, { status: 502 });
	}
	const passed = new Headers();
	for (const name of PASSED_BACK) {
		const value = upstream.headers.get(name);
		if (value) passed.set(name, value);
	}
	return new Response(upstream.status === 204 ? null : answer, {
		status: upstream.status,
		headers: passed
	});
}
