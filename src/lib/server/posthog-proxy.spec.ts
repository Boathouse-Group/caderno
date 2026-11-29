import { describe, expect, it, vi } from 'vitest';
import {
	forwardToPostHog,
	MAX_BODY_BYTES,
	MAX_IN_FLIGHT,
	proxyTarget,
	upstreamUrl,
	type ProxyTarget
} from './posthog-proxy';

const EU = proxyTarget('https://eu.i.posthog.com');

function post(
	body: string | Uint8Array<ArrayBuffer>,
	headers: Record<string, string> = {}
): Request {
	return new Request('https://caderno.example/eventos/e/', {
		method: 'POST',
		headers: {
			'content-type': 'text/plain',
			cookie: 'session=secret',
			'x-forwarded-for': '203.0.113.7',
			'user-agent': 'Test browser',
			...headers
		},
		body
	});
}

describe('where requests go', () => {
	it("sends events to PostHog's EU host and reads the configuration from its assets host", () => {
		expect(EU).toEqual({
			api: 'https://eu.i.posthog.com',
			assets: 'https://eu-assets.i.posthog.com'
		});
		expect(upstreamUrl(EU, '/e/', '?compression=gzip-js')).toBe(
			'https://eu.i.posthog.com/e/?compression=gzip-js'
		);
		expect(upstreamUrl(EU, '/s/', '')).toBe('https://eu.i.posthog.com/s/');
		expect(upstreamUrl(EU, '/i/v0/e/', '')).toBe('https://eu.i.posthog.com/i/v0/e/');
		expect(upstreamUrl(EU, '/flags/', '?v=2')).toBe('https://eu.i.posthog.com/flags/?v=2');
		expect(upstreamUrl(EU, '/array/phc_abc/config', '')).toBe(
			'https://eu-assets.i.posthog.com/array/phc_abc/config'
		);
	});

	it('uses one host for any other PostHog instance', () => {
		const own = proxyTarget('https://posthog.example.org');
		expect(own).toEqual({
			api: 'https://posthog.example.org',
			assets: 'https://posthog.example.org'
		});
	});

	it('forwards no other path: no API, no scripts, no site apps', () => {
		for (const path of [
			'/api/projects/',
			'/static/recorder.js',
			'/array/phc_abc/config.js',
			'/decide/',
			'/e/../api',
			'/i/v1/logs'
		]) {
			expect(upstreamUrl(EU, path, ''), path).toBeNull();
		}
	});
});

describe('forwarding', () => {
	it('sends the body, the query and the content type, and nothing else of the request', async () => {
		const sent: { url: string; init: RequestInit }[] = [];
		const send = ((url: string, init: RequestInit) => {
			sent.push({ url, init });
			return Promise.resolve(
				new Response('{"status":1}', {
					status: 200,
					headers: { 'content-type': 'application/json', 'set-cookie': 'ph=1' }
				})
			);
		}) as typeof fetch;
		const answer = await forwardToPostHog(post('payload'), EU, '/e/', '?ver=1', send);
		expect(answer.status).toBe(200);
		expect(await answer.text()).toBe('{"status":1}');
		expect(answer.headers.get('content-type')).toBe('application/json');
		expect(answer.headers.get('set-cookie')).toBeNull();
		expect(sent).toHaveLength(1);
		expect(sent[0].url).toBe('https://eu.i.posthog.com/e/?ver=1');
		const headers = new Headers(sent[0].init.headers);
		expect([...headers.keys()]).toEqual(['content-type']);
		expect(new TextDecoder().decode(sent[0].init.body as Uint8Array)).toBe('payload');
		expect(sent[0].init.redirect).toBe('error');
	});

	it('reads the configuration with a GET and no body', async () => {
		let method: string | undefined;
		const send = ((_url: string, init: RequestInit) => {
			method = init.method;
			expect(init.body).toBeUndefined();
			return Promise.resolve(Response.json({ sessionRecording: false }));
		}) as typeof fetch;
		const request = new Request('https://caderno.example/eventos/array/phc_abc/config');
		const answer = await forwardToPostHog(request, EU, '/array/phc_abc/config', '', send);
		expect(method).toBe('GET');
		expect(await answer.json()).toEqual({ sessionRecording: false });
	});

	it('answers 404 for another path, 413 for a large body and 502 when PostHog fails', async () => {
		const never = (() => Promise.reject(new Error('PostHog cannot be reached'))) as typeof fetch;
		expect((await forwardToPostHog(post('x'), EU, '/api/x', '', never)).status).toBe(404);
		const large = new Uint8Array(MAX_BODY_BYTES + 1);
		expect((await forwardToPostHog(post(large), EU, '/s/', '', never)).status).toBe(413);
		expect((await forwardToPostHog(post('x'), EU, '/e/', '', never)).status).toBe(502);
	});

	it('takes a body of 1 MiB and refuses one byte more', async () => {
		expect(MAX_BODY_BYTES).toBe(1024 * 1024);
		const ok = (() => Promise.resolve(new Response('{}'))) as typeof fetch;
		const edge = new Uint8Array(MAX_BODY_BYTES);
		expect((await forwardToPostHog(post(edge), EU, '/s/', '', ok)).status).toBe(200);
		const over = new Uint8Array(MAX_BODY_BYTES + 1);
		expect((await forwardToPostHog(post(over), EU, '/s/', '', ok)).status).toBe(413);
	});

	it('answers 503 above the number of requests in flight, and again 200 once they end', async () => {
		const release: (() => void)[] = [];
		const slow = (() =>
			new Promise<Response>((resolve) => {
				release.push(() => resolve(new Response('{}')));
			})) as typeof fetch;
		const running = Array.from({ length: MAX_IN_FLIGHT }, () =>
			forwardToPostHog(post('x'), EU, '/e/', '', slow)
		);
		await vi.waitFor(() => expect(release).toHaveLength(MAX_IN_FLIGHT));

		const refused = await forwardToPostHog(post('x'), EU, '/e/', '', slow);
		expect(refused.status).toBe(503);
		expect(refused.headers.get('retry-after')).toBe('5');
		expect(release).toHaveLength(MAX_IN_FLIGHT);

		release.forEach((done) => done());
		expect((await Promise.all(running)).map((r) => r.status)).toEqual(
			Array(MAX_IN_FLIGHT).fill(200)
		);
		const after = (() => Promise.resolve(new Response('{}'))) as typeof fetch;
		expect((await forwardToPostHog(post('x'), EU, '/e/', '', after)).status).toBe(200);
	});

	it('counts a failed or refused request out of the ones in flight', async () => {
		const fails = (() => Promise.reject(new Error('down'))) as typeof fetch;
		for (let i = 0; i < MAX_IN_FLIGHT + 5; i++) {
			expect((await forwardToPostHog(post('x'), EU, '/e/', '', fails)).status).toBe(502);
		}
		const large = new Uint8Array(MAX_BODY_BYTES + 1);
		for (let i = 0; i < MAX_IN_FLIGHT + 5; i++) {
			expect((await forwardToPostHog(post(large), EU, '/s/', '', fails)).status).toBe(413);
		}
	});

	it('answers 408 to a body that never ends, and frees its place in flight', async () => {
		const ok = (() => Promise.resolve(new Response('{}'))) as typeof fetch;
		const endless = () =>
			new Request('https://caderno.example/eventos/e/', {
				method: 'POST',
				body: new ReadableStream<Uint8Array>({
					start(controller) {
						controller.enqueue(new TextEncoder().encode('{"partial":'));
					}
				}),
				duplex: 'half'
			} as RequestInit);
		const stalled = Array.from({ length: MAX_IN_FLIGHT + 3 }, () =>
			forwardToPostHog(endless(), EU, '/e/', '', ok, 20)
		);
		const statuses = (await Promise.all(stalled)).map((answer) => answer.status);
		expect(statuses.filter((status) => status === 408)).toHaveLength(MAX_IN_FLIGHT);
		expect(statuses.filter((status) => status === 503)).toHaveLength(3);
		expect((await forwardToPostHog(post('x'), EU, '/e/', '', ok)).status).toBe(200);
	});

	it('answers 400 to a body whose stream breaks', async () => {
		const ok = (() => Promise.resolve(new Response('{}'))) as typeof fetch;
		const broken = new Request('https://caderno.example/eventos/e/', {
			method: 'POST',
			body: new ReadableStream<Uint8Array>({
				pull(controller) {
					controller.error(new Error('connection reset'));
				}
			}),
			duplex: 'half'
		} as RequestInit);
		expect((await forwardToPostHog(broken, EU, '/e/', '', ok)).status).toBe(400);
		expect((await forwardToPostHog(post('x'), EU, '/e/', '', ok)).status).toBe(200);
	});

	it.each([204, 205, 304])('passes a %i answer on without a body', async (status) => {
		const send = (() => Promise.resolve(new Response(null, { status }))) as typeof fetch;
		const answer = await forwardToPostHog(post('x'), EU, '/e/', '', send);
		expect(answer.status).toBe(status);
		expect(answer.body).toBeNull();
	});

	it("passes back PostHog's status and its retry-after", async () => {
		const target: ProxyTarget = { api: 'https://ph.example', assets: 'https://ph.example' };
		const send = (() =>
			Promise.resolve(
				new Response(null, { status: 429, headers: { 'retry-after': '30' } })
			)) as typeof fetch;
		const answer = await forwardToPostHog(post('x'), target, '/e/', '', send);
		expect(answer.status).toBe(429);
		expect(answer.headers.get('retry-after')).toBe('30');
	});
});
