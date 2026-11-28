/**
 * The browser's Sentry reports come to `/erros` on this origin and the server forwards them, so
 * the page connects only to itself (`connect-src 'self'`) and ad blockers do not drop them. Only
 * envelopes for the configured DSN go on, to that DSN's own host and project, without the
 * person's cookies, address or browser headers.
 */

/** The largest envelope taken: an error event and its breadcrumbs, with no replay or attachment. */
export const MAX_ENVELOPE_BYTES = 256 * 1024;

/** How long Sentry has to answer before the report is given up. */
export const UPSTREAM_TIMEOUT_MS = 10_000;

export interface TunnelTarget {
	/** The DSN as the browser SDK writes it in the envelope header. */
	dsn: string;
	/** Sentry's envelope endpoint for the DSN's project. */
	envelopeUrl: string;
}

/** The parts of a DSN that name the project: host, public key and project id. */
function dsnKey(dsn: string): string | null {
	try {
		const url = new URL(dsn);
		const project = url.pathname.split('/').pop();
		if (url.protocol !== 'https:' || !url.username || !project || !/^\d+$/.test(project)) {
			return null;
		}
		return `${url.host}|${url.username}|${project}`;
	} catch {
		return null;
	}
}

/** Where envelopes for `dsn` go, or null without a DSN. */
export function tunnelTarget(dsn: string | undefined): TunnelTarget | null {
	if (!dsn || !dsnKey(dsn)) return null;
	const url = new URL(dsn);
	const segments = url.pathname.split('/');
	const project = segments.pop();
	return {
		dsn,
		envelopeUrl: `${url.origin}${segments.join('/')}/api/${project}/envelope/`
	};
}

/** The request body, or null when it is larger than `limit`. */
async function readBody(request: Request, limit: number): Promise<Uint8Array | null> {
	const declared = Number(request.headers.get('content-length'));
	if (declared > limit) return null;
	if (!request.body) return new Uint8Array();
	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > limit) {
			await reader.cancel();
			return null;
		}
		chunks.push(value);
	}
	const body = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		body.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return body;
}

/** The DSN in an envelope's header line, the first line of the envelope. */
function envelopeDsn(body: Uint8Array): string | null {
	const end = body.indexOf(0x0a);
	try {
		const header: unknown = JSON.parse(
			new TextDecoder().decode(end < 0 ? body : body.subarray(0, end))
		);
		const dsn = (header as { dsn?: unknown } | null)?.dsn;
		return typeof dsn === 'string' ? dsn : null;
	} catch {
		return null;
	}
}

/** The upstream headers the browser SDK reads to back off. */
const PASSED_BACK = ['retry-after', 'x-sentry-rate-limits'];

/**
 * Checks one envelope and forwards it to `target`: 413 when it is too large, 400 when its header
 * has no DSN, 403 when the DSN is another one, and Sentry's own status otherwise (502 when
 * Sentry cannot be reached or does not answer within `UPSTREAM_TIMEOUT_MS`). Nothing of the request goes on but the envelope itself.
 */
export async function forwardEnvelope(
	request: Request,
	target: TunnelTarget,
	send: typeof fetch = fetch
): Promise<Response> {
	const body = await readBody(request, MAX_ENVELOPE_BYTES);
	if (!body) return new Response(null, { status: 413 });
	const dsn = envelopeDsn(body);
	if (!dsn) return new Response(null, { status: 400 });
	if (dsnKey(dsn) !== dsnKey(target.dsn)) return new Response(null, { status: 403 });
	let upstream: Response;
	try {
		upstream = await send(target.envelopeUrl, {
			method: 'POST',
			headers: { 'content-type': 'application/x-sentry-envelope' },
			body: body as Uint8Array<ArrayBuffer>,
			redirect: 'error',
			signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
		});
	} catch {
		return new Response(null, { status: 502 });
	}
	// The timeout's signal is still on the body: when it fires first, the cancel rejects, and
	// Sentry's answer stands.
	await upstream.body?.cancel().catch(() => {});
	const headers = new Headers();
	for (const name of PASSED_BACK) {
		const value = upstream.headers.get(name);
		if (value) headers.set(name, value);
	}
	return new Response(null, { status: upstream.status, headers });
}
