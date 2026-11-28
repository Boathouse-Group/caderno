import { getClient } from '@sentry/sveltekit';
import { describe, expect, it, vi } from 'vitest';
import { parseSentryDsn } from '../../env';
import { fallback, POST } from '../../routes/erros/+server';
import {
	forwardEnvelope,
	MAX_ENVELOPE_BYTES,
	tunnelTarget,
	UPSTREAM_TIMEOUT_MS
} from './sentry-tunnel';

const DSN = 'https://0123456789abcdef0123456789abcdef@o1.ingest.de.sentry.io/42';
const target = tunnelTarget(DSN)!;

function envelope(dsn: unknown, item = '{"type":"event"}\n{"message":"boom"}'): string {
	return `${JSON.stringify({ event_id: 'e1', sent_at: '2026-11-28T00:00:00Z', dsn })}\n${item}`;
}

function post(body: BodyInit, headers: Record<string, string> = {}): Request {
	return new Request('https://caderno.io/erros', {
		method: 'POST',
		headers: { 'content-type': 'text/plain;charset=UTF-8', cookie: 'session=secret', ...headers },
		body
	});
}

function sentryAnswering(status = 200, headers: Record<string, string> = {}) {
	return vi.fn<typeof fetch>(() => Promise.resolve(new Response('{}', { status, headers })));
}

describe('the tunnel target', () => {
	it("is the DSN project's envelope endpoint on the DSN's host", () => {
		expect(target.envelopeUrl).toBe('https://o1.ingest.de.sentry.io/api/42/envelope/');
		expect(tunnelTarget(undefined)).toBeNull();
		expect(tunnelTarget('')).toBeNull();
	});
});

describe('forwarding an envelope', () => {
	it('sends an envelope for the configured DSN to Sentry as it came, and nothing else', async () => {
		const body = envelope(DSN);
		const send = sentryAnswering(200, {
			'x-sentry-rate-limits': '60:error:org',
			'set-cookie': 'a=b'
		});
		const response = await forwardEnvelope(post(body), target, send);
		expect(response.status).toBe(200);
		expect(response.headers.get('x-sentry-rate-limits')).toBe('60:error:org');
		expect(response.headers.get('set-cookie')).toBeNull();
		expect(send).toHaveBeenCalledOnce();
		const [url, init] = send.mock.calls[0];
		expect(url).toBe('https://o1.ingest.de.sentry.io/api/42/envelope/');
		expect(new Headers(init?.headers).get('cookie')).toBeNull();
		expect([...new Headers(init?.headers).keys()]).toEqual(['content-type']);
		expect(new TextDecoder().decode(init?.body as Uint8Array)).toBe(body);
	});

	it('refuses an envelope for another DSN, another key or no DSN', async () => {
		const send = sentryAnswering();
		const other = [
			'https://0123456789abcdef0123456789abcdef@o1.ingest.de.sentry.io/43',
			'https://ffffffffffffffffffffffffffffffff@o1.ingest.de.sentry.io/42',
			'https://0123456789abcdef0123456789abcdef@evil.example/42'
		];
		for (const dsn of other) {
			expect((await forwardEnvelope(post(envelope(dsn)), target, send)).status, dsn).toBe(403);
		}
		expect((await forwardEnvelope(post(envelope(undefined)), target, send)).status).toBe(400);
		expect((await forwardEnvelope(post('not json\n{}'), target, send)).status).toBe(400);
		expect(send).not.toHaveBeenCalled();
	});

	it('refuses an envelope larger than the limit, declared or streamed', async () => {
		const send = sentryAnswering();
		const big = envelope(DSN, `{"type":"event"}\n${'x'.repeat(MAX_ENVELOPE_BYTES)}`);
		expect((await forwardEnvelope(post(big), target, send)).status).toBe(413);
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode(big));
				controller.close();
			}
		});
		const streamed = new Request('https://caderno.io/erros', {
			method: 'POST',
			body: stream,
			duplex: 'half'
		} as RequestInit);
		expect((await forwardEnvelope(streamed, target, send)).status).toBe(413);
		expect(send).not.toHaveBeenCalled();
	});

	it('takes an envelope of 200 KB and refuses one of 300 KB', async () => {
		expect(MAX_ENVELOPE_BYTES).toBe(256 * 1024);
		const send = sentryAnswering();
		const item = (kilobytes: number) => `{"type":"event"}\n${'x'.repeat(kilobytes * 1024)}`;
		expect((await forwardEnvelope(post(envelope(DSN, item(200))), target, send)).status).toBe(200);
		expect((await forwardEnvelope(post(envelope(DSN, item(300))), target, send)).status).toBe(413);
		expect(send).toHaveBeenCalledOnce();
	});

	it('answers 502 when Sentry cannot be reached', async () => {
		const send = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('fetch failed')));
		expect((await forwardEnvelope(post(envelope(DSN)), target, send)).status).toBe(502);
	});

	it('gives up on Sentry after the timeout and answers 502', async () => {
		const timeout = new AbortController();
		const spy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
		const send = vi.fn<typeof fetch>(
			(_url, init) =>
				new Promise((_resolve, reject) => {
					init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
				})
		);
		const response = forwardEnvelope(post(envelope(DSN)), target, send);
		await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
		expect(spy).toHaveBeenCalledWith(UPSTREAM_TIMEOUT_MS);
		expect(UPSTREAM_TIMEOUT_MS).toBe(10_000);
		timeout.abort(new DOMException('timed out', 'TimeoutError'));
		expect((await response).status).toBe(502);
		spy.mockRestore();
	});

	it("answers with Sentry's status when the timeout fires on the body it still has open", async () => {
		const failing = new ReadableStream({
			start: (controller) => controller.error(new DOMException('timed out', 'TimeoutError'))
		});
		const send = vi.fn<typeof fetch>(() =>
			Promise.resolve(new Response(failing, { status: 429, headers: { 'retry-after': '30' } }))
		);
		const response = await forwardEnvelope(post(envelope(DSN)), target, send);
		expect(response.status).toBe(429);
		expect(response.headers.get('retry-after')).toBe('30');
	});
});

describe('without a DSN', () => {
	it('validates the variable: unset or a DSN', () => {
		expect(parseSentryDsn(undefined)).toBeUndefined();
		expect(parseSentryDsn(' ')).toBeUndefined();
		expect(parseSentryDsn(DSN)).toBe(DSN);
		for (const bad of [
			'not a url',
			'http://key@o1.ingest.de.sentry.io/42',
			'https://o1.ingest.de.sentry.io/42',
			'https://key@o1.ingest.de.sentry.io/',
			'https://key@o1.ingest.de.sentry.io/42?x=1'
		]) {
			expect(() => parseSentryDsn(bad), bad).toThrow(/PUBLIC_SENTRY_DSN/);
		}
	});

	// Loading hooks.server.ts imports the whole server graph, which takes about 3.4 s.
	it('answers 404 at the tunnel and starts no SDK', { timeout: 30_000 }, async () => {
		const event = { request: post(envelope(DSN)), locals: { clientIp: '127.0.0.1' } };
		const response = await POST(event as unknown as Parameters<typeof POST>[0]);
		expect(response.status).toBe(404);
		expect((await fallback(event as unknown as Parameters<typeof fallback>[0])).status).toBe(404);
		const hooks = await import('../../hooks.server');
		expect(hooks.handle).toBeTypeOf('function');
		expect(getClient()).toBeUndefined();
	});
});
