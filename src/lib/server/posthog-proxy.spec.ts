import { describe, expect, it } from 'vitest';
import {
	forwardToPostHog,
	MAX_BODY_BYTES,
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
