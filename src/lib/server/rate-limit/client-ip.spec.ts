import { isIP } from 'node:net';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { rateLimit } from '#lib/server/db/schema.ts';
import {
	normalizeIp,
	resolveClientIp,
	socketAddress,
	trustedProxyList,
	UNKNOWN_CLIENT_IP
} from './client-ip';
import { enforce, RateLimitError } from './limiter';
import { DEFAULT_RATE_LIMITS } from './rules';

describe('the client address', () => {
	it('is the connection’s address when no proxy is trusted, whatever the client sends', () => {
		expect(resolveClientIp('203.0.113.7', '1.2.3.4', null)).toBe('203.0.113.7');
		expect(resolveClientIp('::ffff:203.0.113.7', null, null)).toBe('203.0.113.7');
	});

	it('is read from X-Forwarded-For only behind a trusted proxy, from the right', () => {
		const proxies = trustedProxyList(['10.42.0.0/16', '192.0.2.10']);
		// The client wrote "1.2.3.4" itself; the ingress appended the real address.
		expect(resolveClientIp('10.42.3.4', '1.2.3.4, 198.51.100.9', proxies)).toBe('198.51.100.9');
		// Two proxies in a row are both skipped.
		expect(resolveClientIp('10.42.3.4', '198.51.100.9, 192.0.2.10', proxies)).toBe('198.51.100.9');
		// A request that does not come from a trusted proxy keeps its own address.
		expect(resolveClientIp('203.0.113.7', '1.2.3.4', proxies)).toBe('203.0.113.7');
		// A header that only names proxies: the first of them.
		expect(resolveClientIp('10.42.3.4', '10.42.0.1', proxies)).toBe('10.42.0.1');
		// A malformed hop is not believed.
		expect(resolveClientIp('10.42.3.4', 'not-an-ip', proxies)).toBe('10.42.3.4');
		expect(resolveClientIp('10.42.3.4', '', proxies)).toBe('10.42.3.4');
	});

	it('normalises IPv4-mapped and upper-case IPv6 addresses', () => {
		expect(normalizeIp('::FFFF:10.0.0.1')).toBe('10.0.0.1');
		expect(normalizeIp('2001:DB8::1')).toBe('2001:db8::1');
	});

	it('refuses a trusted proxy that is not an address or a range', () => {
		expect(() => trustedProxyList(['10.0.0.0/40'])).toThrow('TRUSTED_PROXIES');
		expect(() => trustedProxyList(['proxy.local'])).toThrow('TRUSTED_PROXIES');
		expect(trustedProxyList([])).toBeNull();
	});

	it('is one shared unknown address when the connection has none, never a throw or an exemption', () => {
		const missing: unknown[] = [];
		const onMissing = (err: unknown) => missing.push(err);
		const read = () => {
			throw new Error('Could not determine clientAddress');
		};
		expect(socketAddress(read, onMissing)).toBe(UNKNOWN_CLIENT_IP);
		expect(socketAddress(() => '', onMissing)).toBe(UNKNOWN_CLIENT_IP);
		expect(socketAddress(() => 'not-an-ip', onMissing)).toBe(UNKNOWN_CLIENT_IP);
		expect(missing).toHaveLength(3);
		expect(socketAddress(() => '203.0.113.7', onMissing)).toBe('203.0.113.7');
		expect(missing).toHaveLength(3);
		// A valid address, so Better Auth's limits count it too; the header never replaces it.
		expect(isIP(UNKNOWN_CLIENT_IP)).toBe(4);
		const trusted = trustedProxyList(['10.0.0.0/8']);
		expect(resolveClientIp(socketAddress(read), '198.51.100.9', trusted)).toBe(UNKNOWN_CLIENT_IP);
	});

	it('puts every request without an address in the same rate-limit bucket', async () => {
		await db.delete(rateLimit).where(eq(rateLimit.key, `contact_ip:${UNKNOWN_CLIENT_IP}`));
		const rules = { ...DEFAULT_RATE_LIMITS, contact_ip: { max: 2, window: 60 } };
		// Two requests without an address, then a third: the third is refused.
		const fromNowhere = () =>
			socketAddress(() => {
				throw new Error('Could not determine clientAddress');
			});
		await enforce([['contact_ip', fromNowhere()]], rules);
		await enforce([['contact_ip', fromNowhere()]], rules);
		await expect(enforce([['contact_ip', fromNowhere()]], rules)).rejects.toBeInstanceOf(
			RateLimitError
		);
	});
});
